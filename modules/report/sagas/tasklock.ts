/**
 * One editor per case in this browser profile (the Web Locks API, one exclusive lock per case).
 *
 * The window that mounts a case's editor asks for the case's lock with `steal: true`, so the tab
 * that opened the case last edits it. A tab whose lock was taken turns read-only (`shadowed`) and
 * queues a plain request; when the other tab closes, crashes or moves on, the lock comes back and
 * this tab reloads the report before editing again. Changes not yet saved when the lock is taken are
 * saved at once; when that fails they stay in this computer's draft store and the reader is told.
 * Without the Web Locks API the window edits as the owner and the gap is logged: the version base,
 * the merge and the choice dialog still keep two editors from overwriting each other.
 */
import { buffers, eventChannel, type EventChannel } from "redux-saga";
import { call, put, race, select, take } from "redux-saga/effects";
import { logger } from "@/modules/logger";
import {
  reportActions,
  type ReportLockState,
  type ReportState,
} from "@/modules/report/reducer";
import { saveSaga } from "@/modules/report/sagas";
import type { RootState } from "@/store/state";

/** Prefix of the per-case lock names. */
export const CASE_LOCK_PREFIX = "reporting-workspace.case";

/**
 * @param caseId - Case.
 * @returns The lock name of a case.
 */
export const caseLockName = (caseId: string): string =>
  `${CASE_LOCK_PREFIX}:${caseId}`;

/** @returns Whether this browser offers the Web Locks API. */
export const hasLockManager = (): boolean =>
  typeof navigator !== "undefined" && Boolean(navigator.locks);

/**
 * Opens a case's lock: takes it at once (`steal`), and after losing it queues for it again.
 *
 * @param caseId - Case.
 * @returns A channel emitting `owner` and `shadowed`; closing it lets the lock go.
 */
export const createCaseLockChannel = (
  caseId: string,
): EventChannel<Exclude<ReportLockState, "none">> =>
  eventChannel<Exclude<ReportLockState, "none">>((emit) => {
    const name = caseLockName(caseId);
    let closed = false;
    let release: (() => void) | null = null;
    let queued: AbortController | null = null;
    const request = (steal: boolean) => {
      const controller = steal ? null : new AbortController();
      queued = controller;
      navigator.locks
        .request(
          name,
          steal
            ? { mode: "exclusive", steal: true }
            : {
                mode: "exclusive",
                signal: (controller as AbortController).signal,
              },
          () => {
            queued = null;
            emit("owner");
            return new Promise<void>((resolve) => {
              release = resolve;
            });
          },
        )
        .then(
          () => {
            release = null;
          },
          (error: unknown) => {
            release = null;
            if (closed) return;
            // Another tab stole the lock: read-only until it comes back.
            if ((error as DOMException)?.name === "AbortError") {
              emit("shadowed");
              request(false);
              return;
            }
            logger.error("report: case lock failed", { caseId }, error);
            emit("owner");
          },
        );
    };
    request(true);
    return () => {
      closed = true;
      if (release) release();
      else if (queued) queued.abort();
    };
  }, buffers.expanding());

/** @returns The report slice. */
const selectReportState = (state: RootState): ReportState => state.report;

/**
 * Reacts to a lock change of the open case.
 *
 * @param caseId - Case.
 * @param status - The new state.
 * @param previous - The state before.
 */
export function* lockChangedSaga(
  caseId: string,
  status: Exclude<ReportLockState, "none">,
  previous: ReportLockState,
) {
  yield put(reportActions.LOCK_CHANGED(status));
  if (status === "shadowed") {
    const report: ReportState = yield select(selectReportState);
    if (report.data.caseId !== caseId || !report.data.unsavedDocument) return;
    // Save what this tab typed before the other one took over; the draft store keeps it otherwise.
    yield call(saveSaga, { force: true });
    const after: ReportState = yield select(selectReportState);
    if (after.data.unsavedDocument)
      yield put(reportActions.NOTIFY("unsavedOnTakeover"));
    return;
  }
  // Back from read-only: the other tab may have saved meanwhile; start from the server's latest.
  if (previous === "shadowed") yield put(reportActions.RELOAD({ caseId }));
}

/**
 * Holds the lock of the case whose editor is mounted in this window.
 *
 * @param action - `report/EDITOR_MOUNTED`.
 */
export function* caseLockSaga(
  action: ReturnType<typeof reportActions.EDITOR_MOUNTED>,
) {
  const { caseId } = action.payload;
  if (!hasLockManager()) {
    logger.error(
      "report: the Web Locks API is unavailable, so a case cannot be limited to one editing tab",
      { caseId },
    );
    yield put(reportActions.LOCK_CHANGED("owner"));
    return;
  }
  const channel: EventChannel<Exclude<ReportLockState, "none">> = yield call(
    createCaseLockChannel,
    caseId,
  );
  let previous: ReportLockState = "none";
  try {
    while (true) {
      const { status } = yield race({
        status: take(channel),
        unmounted: take(
          (candidate: { type: string; payload?: { caseId?: string } }) =>
            candidate.type === reportActions.EDITOR_UNMOUNTED.type &&
            candidate.payload?.caseId === caseId,
        ),
      });
      if (!status) break;
      yield call(lockChangedSaga, caseId, status, previous);
      previous = status;
    }
  } finally {
    channel.close();
    yield put(reportActions.LOCK_CHANGED("none"));
  }
}
