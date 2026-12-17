/**
 * One editor per case in this browser profile (the Web Locks API, one exclusive lock per case).
 *
 * The window that mounts a case's editor takes the case's lock only when it is free, so the tab that
 * opened the case first keeps editing it. Every later tab of that case is read-only (`shadowed`),
 * says so, and queues for the lock: when the editing tab closes, crashes or moves on, the next tab
 * gets it and reloads the report before editing. "Edit here instead" (`report/TAKE_LOCK`) takes
 * the lock over (`steal`), and the tab it was taken from turns read-only and queues in turn. A tab
 * that held the lock and is reloaded takes it back (`caseLock.reclaimAfterReload`); a report reload
 * that remounts the editor keeps it (`caseLock.remountGraceMs`), and a report pane popped out of the
 * editing tab, or returned to it, takes it from its own family (`windowFamilyToken`). Changes not yet saved when the
 * lock is taken are saved at once; when that fails they stay in this computer's draft store and the
 * reader is told. Without the Web Locks API the window edits as the owner and the gap is logged: the
 * version base, the merge and the choice dialog still keep two editors from overwriting each other.
 */
import { buffers, eventChannel, type EventChannel } from "redux-saga";
import { call, delay, put, race, select, take } from "redux-saga/effects";
import { logger } from "@/modules/logger";
import { REPORT_CONFIG } from "@/modules/report/config";
import {
  reportActions,
  type ReportLockState,
  type ReportState,
} from "@/modules/report/reducer";
import { saveSaga } from "@/modules/report/sagas";
import {
  deleteLocalValue,
  pruneLocalRows,
  readLocalRow,
  writeLocalValue,
} from "@/modules/storage";
import { selectPoppedPanes } from "@/modules/workstation/selectors";
import type { RootState } from "@/store/state";

/** A lock state the lock itself reports. */
export type CaseLockStatus = Exclude<ReportLockState, "none">;

/**
 * @param caseId - Case.
 * @returns The lock name of a case.
 */
export const caseLockName = (caseId: string): string =>
  `${REPORT_CONFIG.caseLock.namePrefix}:${caseId}`;

/** @returns Whether this browser offers the Web Locks API. */
export const hasLockManager = (): boolean =>
  typeof navigator !== "undefined" && Boolean(navigator.locks);

/** Session storage key naming the case this tab edits; it outlives a reload of the tab. */
const heldKey = (): string => `${REPORT_CONFIG.caseLock.namePrefix}.held`;

/**
 * Remembers in this tab's session storage which case it edits, or forgets it.
 *
 * @param caseId - Case this tab edits; `null` when it edits none.
 */
export const rememberHeldCase = (caseId: string | null): void => {
  try {
    if (caseId) sessionStorage.setItem(heldKey(), caseId);
    else sessionStorage.removeItem(heldKey());
  } catch (error) {
    logger.error("report: the case lock marker could not be stored", {}, error);
  }
};

/** @returns Whether this page load is a reload of the tab. */
const isReload = (): boolean => {
  const [entry] = performance.getEntriesByType("navigation") as
    PerformanceNavigationTiming[] | [];
  return entry?.type === "reload";
};

/**
 * @param caseId - Case.
 * @returns Whether this page load is a reload of a tab that was editing the case.
 */
export const wasEditingBeforeReload = (caseId: string): boolean => {
  if (!REPORT_CONFIG.caseLock.reclaimAfterReload) return false;
  try {
    return isReload() && sessionStorage.getItem(heldKey()) === caseId;
  } catch {
    return false;
  }
};

/** Session storage key of this window family's token. */
const familyKey = (): string => `${REPORT_CONFIG.caseLock.namePrefix}.family`;

/** Key prefix of the records naming the window family that edits a case. */
const holderPrefix = (): string =>
  `${REPORT_CONFIG.caseLock.namePrefix}.holder:`;

/**
 * @param caseId - Case.
 * @returns Key of the IndexedDB `local` row naming the window family that edits the case.
 */
const holderKey = (caseId: string): string => `${holderPrefix()}${caseId}`;

/** This window's family token, once read. */
let familyToken: string | null = null;

/**
 * The token of this window's family: a tab and the pane windows it popped out share it, so the
 * editing moves with a popped-out report pane instead of going to another tab. A pane window takes
 * its opener's token; a tab keeps its own across a reload and gets a fresh one otherwise (a tab
 * opened from another one starts with a copy of its session storage).
 *
 * @returns The token.
 */
export const windowFamilyToken = (): string => {
  if (familyToken) return familyToken;
  let token: string | null = null;
  try {
    token =
      (window.opener as Window | null)?.sessionStorage.getItem(familyKey()) ??
      null;
    if (!token && isReload()) token = sessionStorage.getItem(familyKey());
  } catch {
    token = null;
  }
  familyToken = token ?? crypto.randomUUID();
  try {
    sessionStorage.setItem(familyKey(), familyToken);
  } catch (error) {
    logger.error(
      "report: the window family token could not be stored",
      {},
      error,
    );
  }
  return familyToken;
};

/**
 * Records in the workspace IndexedDB (`local` store, shared by every window of the browser) that
 * this window's family edits the case, or clears the record when it is this family's. Writing a
 * record also prunes the records older than `caseLock.holderKeepMs`.
 *
 * @param caseId - Case.
 * @param editing - Whether this window now edits the case.
 * @returns Settles once the record is written or the failure logged.
 */
export const recordFamilyHolder = async (
  caseId: string,
  editing: boolean,
): Promise<void> => {
  try {
    if (editing) {
      await writeLocalValue(holderKey(caseId), windowFamilyToken());
      await pruneLocalRows(holderPrefix(), {
        olderThan: Date.now() - REPORT_CONFIG.caseLock.holderKeepMs,
      });
    } else await deleteLocalValue(holderKey(caseId), windowFamilyToken());
  } catch (error) {
    logger.error(
      "report: the case lock holder could not be stored",
      { caseId },
      error,
    );
  }
};

/**
 * @param caseId - Case.
 * @returns Whether another window of this family edits the case (a popped-out report pane or the
 *   tab it returns to); false when the record is older than `caseLock.holderKeepMs` or unreadable.
 */
export const isHeldByFamily = async (caseId: string): Promise<boolean> => {
  try {
    const row = await readLocalRow(holderKey(caseId));
    return (
      row?.value === windowFamilyToken() &&
      row.updatedAt >= Date.now() - REPORT_CONFIG.caseLock.holderKeepMs
    );
  } catch (error) {
    logger.error(
      "report: the case lock holder could not be read",
      { caseId },
      error,
    );
    return false;
  }
};

/** What `openCaseLock` needs. */
export interface CaseLockOptions {
  /** The lock manager (`navigator.locks`). */
  locks: LockManager;
  /** Lock name. */
  name: string;
  /** Take the lock even when another tab holds it (this tab held it before a reload). */
  reclaim: boolean;
  /** Called on every change of this tab's state. */
  onChange: (status: CaseLockStatus) => void;
  /** Called when the lock manager fails; the tab then edits as the owner. */
  onError: (error: unknown) => void;
}

/** A case lock opened by `openCaseLock`. */
export interface CaseLock {
  /** Takes the lock from the tab holding it ("Edit here instead"); no-op while this tab owns it. */
  takeOver: () => void;
  /** Lets the lock go, or leaves the queue. */
  close: () => void;
  /** @returns Whether this window holds the lock now. */
  isOwner: () => boolean;
}

/**
 * The lock's state machine: free → `owner`; held elsewhere → `shadowed` and queued; granted from
 * the queue → `owner`; taken by another tab → `shadowed` and queued again; `takeOver` → `owner`.
 *
 * @param options - See `CaseLockOptions`.
 * @returns The lock's handle.
 */
export const openCaseLock = ({
  locks,
  name,
  reclaim,
  onChange,
  onError,
}: CaseLockOptions): CaseLock => {
  let closed = false;
  let status: CaseLockStatus | null = null;
  let release: (() => void) | null = null;
  let queued: AbortController | null = null;
  const set = (next: CaseLockStatus) => {
    if (closed || status === next) return;
    status = next;
    onChange(next);
  };
  /**
   * Sends one lock request and follows its outcome. Only the request holding the lock may forget
   * `release`: a request this tab dropped can settle after a newer one was granted.
   */
  const send = (
    request: (hold: () => Promise<void>) => Promise<unknown>,
    controller: AbortController | null,
  ) => {
    let granted: (() => void) | null = null;
    const forget = () => {
      if (granted && release === granted) release = null;
    };
    const hold = () => {
      queued = null;
      set("owner");
      return new Promise<void>((resolve) => {
        granted = resolve;
        release = resolve;
      });
    };
    request(hold).then(forget, (error: unknown) => {
      forget();
      // This tab left the queue itself (closed or taking over).
      if (closed || controller?.signal.aborted) return;
      if ((error as DOMException)?.name === "AbortError") {
        // Another tab took the lock: read-only until it comes back.
        set("shadowed");
        queue();
        return;
      }
      onError(error);
      set("owner");
    });
  };
  const queue = () => {
    const controller = new AbortController();
    queued = controller;
    send(
      (hold) =>
        locks.request(
          name,
          { mode: "exclusive", signal: controller.signal },
          hold,
        ),
      controller,
    );
  };
  const steal = () => {
    queued?.abort();
    queued = null;
    send(
      (hold) => locks.request(name, { mode: "exclusive", steal: true }, hold),
      null,
    );
  };
  if (reclaim) steal();
  else
    send(
      (hold) =>
        locks.request(
          name,
          { mode: "exclusive", ifAvailable: true },
          (lock) => {
            if (lock) return hold();
            set("shadowed");
            queue();
            return undefined;
          },
        ),
      null,
    );
  return {
    takeOver: () => {
      if (!closed && status !== "owner") steal();
    },
    isOwner: () => status === "owner",
    close: () => {
      closed = true;
      if (release) release();
      else queued?.abort();
    },
  };
};

/** A case lock as a saga channel plus its take-over. */
export interface CaseLockChannel {
  channel: EventChannel<CaseLockStatus>;
  takeOver: () => void;
  /** @returns Whether this window holds the lock now. */
  isOwner: () => boolean;
}

/**
 * Opens a case's lock as a saga channel.
 *
 * @param caseId - Case.
 * @param reclaim - Take the lock even when another tab holds it (this tab or its family held it).
 * @returns The channel emitting `owner` and `shadowed` (closing it lets the lock go) and the
 *   take-over.
 */
export const createCaseLockChannel = (
  caseId: string,
  reclaim: boolean,
): CaseLockChannel => {
  let lock: CaseLock | null = null;
  const channel = eventChannel<CaseLockStatus>((emit) => {
    lock = openCaseLock({
      locks: navigator.locks,
      name: caseLockName(caseId),
      reclaim,
      onChange: emit,
      onError: (error) =>
        logger.error("report: case lock failed", { caseId }, error),
    });
    return () => lock?.close();
  }, buffers.expanding());
  return {
    channel,
    takeOver: () => lock?.takeOver(),
    isOwner: () => Boolean(lock?.isOwner()),
  };
};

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
  status: CaseLockStatus,
  previous: ReportLockState,
) {
  yield put(reportActions.LOCK_CHANGED(status));
  yield call(rememberHeldCase, status === "owner" ? caseId : null);
  if (status === "owner") yield call(recordFamilyHolder, caseId, true);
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

/** Cases whose lock a saga of this window holds or waits for. */
const casesWithLockSaga = new Set<string>();

/**
 * Holds the lock of the case whose editor is mounted in this window. An editor that unmounts and
 * mounts again within `caseLock.remountGraceMs` (a reload of the report) keeps the lock, so a
 * waiting tab does not take it in between.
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
  // The editor mounted again while this window's saga still holds the case.
  if (casesWithLockSaga.has(caseId)) return;
  casesWithLockSaga.add(caseId);
  const heldByFamily: boolean = yield call(isHeldByFamily, caseId);
  const { channel, takeOver, isOwner }: CaseLockChannel = yield call(
    createCaseLockChannel,
    caseId,
    wasEditingBeforeReload(caseId) || heldByFamily,
  );
  const ofCase =
    (type: string) =>
    (candidate: { type: string; payload?: { caseId?: string } }) =>
      candidate.type === type && candidate.payload?.caseId === caseId;
  let previous: ReportLockState = "none";
  try {
    while (true) {
      const { status, takeOverAsked, unmounted } = yield race({
        status: take(channel),
        takeOverAsked: take(ofCase(reportActions.TAKE_LOCK.type)),
        unmounted: take(ofCase(reportActions.EDITOR_UNMOUNTED.type)),
      });
      if (takeOverAsked) {
        yield call(takeOver);
        continue;
      }
      if (unmounted) {
        // A report pane popping out keeps the lock until its window takes it over.
        const popped: string[] = yield select(selectPoppedPanes);
        const { remounted } = yield race({
          remounted: take(ofCase(reportActions.EDITOR_MOUNTED.type)),
          gone: delay(
            popped.includes("report")
              ? REPORT_CONFIG.caseLock.popOutHandoffMs
              : REPORT_CONFIG.caseLock.remountGraceMs,
          ),
        });
        if (!remounted) break;
        // The pane came back while its window held the case: take it back from the family.
        const familyHolds: boolean = yield call(isHeldByFamily, caseId);
        if (!isOwner() && familyHolds) yield call(takeOver);
        if (previous !== "none")
          yield put(reportActions.LOCK_CHANGED(previous));
        continue;
      }
      if (!status) break;
      yield call(lockChangedSaga, caseId, status, previous);
      previous = status;
    }
  } finally {
    casesWithLockSaga.delete(caseId);
    // A window whose lock its pop-out took leaves the family's record to that window.
    if (isOwner()) {
      yield call(recordFamilyHolder, caseId, false);
      yield call(rememberHeldCase, null);
    }
    channel.close();
    yield put(reportActions.LOCK_CHANGED("none"));
  }
}
