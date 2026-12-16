/**
 * What happens when another window saved the report first (a 409 with the server's latest version).
 *
 * - merge: the version the local text grew from (base), the local text (ours) and the server's
 *   latest (theirs) are merged three ways (`merge.ts`). A clean merge goes into the editor, grows
 *   from their version and is saved by the normal autosave; a toast and the status bar say "Merged
 *   with changes made in another window".
 * - choice: an unmergeable pair opens the dialog (`report/CONFLICT_UNRESOLVED`). "Keep the text in
 *   this window" saves ours on top of theirs. "Use the version saved at …" first saves ours as a
 *   `conflict` version (kept in the history as not used), then theirs again on top, so the latest
 *   version is the chosen text and nothing is lost.
 * - cross-tab notice: every saved version, sign and reopen is announced on a BroadcastChannel; a tab
 *   of the same case without local changes reloads, so a read-only tab follows the editing one.
 */
import { eventChannel, type EventChannel } from "redux-saga";
import { call, put, select, take, takeEvery } from "redux-saga/effects";
import { logger } from "@/modules/logger";
import {
  getEditorDocument,
  replaceDocument,
} from "@/modules/report/editor/bridge";
import { mergeDocuments, type MergeResult } from "@/modules/report/merge";
import { reportActions, type ReportState } from "@/modules/report/reducer";
import type { DocumentNode } from "@/modules/report/schema";
import {
  fetchVersion,
  postVersion,
  type AppendVersionResponse,
  type VersionResponse,
} from "@/modules/report/services";
import { statusActions } from "@/modules/status/reducer";
import type { RootState } from "@/store/state";

/** Name of the channel the tabs of this browser announce report changes on. */
export const REPORT_CHANNEL_NAME = "reporting-workspace.report";

/** A report change announced to the other tabs. */
export interface ReportChangeMessage {
  kind: "report-changed";
  caseId: string;
  seq: number;
  /** Id of the announcing tab, so it ignores its own message. */
  tabId: string;
}

/** This tab's id on the channel. */
const TAB_ID =
  typeof crypto !== "undefined" && "randomUUID" in crypto
    ? crypto.randomUUID()
    : String(Math.random());

/** @returns The report slice. */
const selectReportState = (state: RootState): ReportState => state.report;

/**
 * Loads the version the local text grew from.
 *
 * @param caseId - Case.
 * @param report - The report slice.
 * @returns The base document: the stored version `baseSeq`, else the last saved one.
 */
function* baseDocumentSaga(caseId: string, report: ReportState) {
  const { baseSeq, savedDocument } = report.data;
  if (baseSeq >= 1)
    try {
      const version: VersionResponse = yield call(
        fetchVersion,
        caseId,
        baseSeq,
      );
      return version.document;
    } catch (error) {
      logger.error(
        "report: base version read failed",
        { caseId, baseSeq },
        error,
      );
    }
  return savedDocument;
}

/**
 * Merges or asks after a 409.
 *
 * @param action - `report/VERSION_CONFLICT`.
 */
export function* conflictSaga(
  action: ReturnType<typeof reportActions.VERSION_CONFLICT>,
) {
  const { caseId, latest } = action.payload;
  const report: ReportState = yield select(selectReportState);
  if (report.data.caseId !== caseId) return;
  const ours: DocumentNode | null =
    getEditorDocument() ?? report.data.unsavedDocument;
  const base: DocumentNode | null = yield call(
    baseDocumentSaga,
    caseId,
    report,
  );
  if (!ours || !base) {
    yield put(reportActions.CONFLICT_UNRESOLVED({ caseId }));
    return;
  }
  const result: MergeResult = mergeDocuments(base, ours, latest.document);
  if (result.kind === "conflict") {
    yield put(reportActions.CONFLICT_UNRESOLVED({ caseId }));
    return;
  }
  yield put(
    reportActions.MERGED({
      caseId,
      seq: latest.seq,
      theirs: latest.document,
      merged: result.document,
    }),
  );
  yield call(replaceDocument, caseId, result.document);
  yield put(reportActions.NOTIFY("merged"));
  yield put(
    statusActions.POST({ source: "report", key: "reportMerged", tone: "ok" }),
  );
  yield put(reportActions.RETRY_SAVE());
}

/**
 * Carries out the reader's choice in the conflict dialog.
 *
 * @param action - `report/RESOLVE_CONFLICT`.
 */
export function* resolveConflictSaga(
  action: ReturnType<typeof reportActions.RESOLVE_CONFLICT>,
) {
  const report: ReportState = yield select(selectReportState);
  const { caseId, conflict, epoch, unsavedDocument } = report.data;
  if (!caseId || !conflict) return;
  const ours = getEditorDocument() ?? unsavedDocument;
  if (action.payload.choice === "ours" || !ours) {
    // Ours grows from theirs now; the autosave stores it on top.
    yield put(
      reportActions.MERGED({
        caseId,
        seq: conflict.seq,
        theirs: conflict.document,
        merged: ours ?? conflict.document,
      }),
    );
    yield put(reportActions.RETRY_SAVE());
    return;
  }
  try {
    const kept: AppendVersionResponse = yield call(postVersion, caseId, {
      baseSeq: conflict.seq,
      epoch,
      document: ours,
      kind: "conflict",
    });
    const chosen: AppendVersionResponse = yield call(postVersion, caseId, {
      baseSeq: kept.version.seq,
      epoch,
      document: conflict.document,
    });
    yield put(
      reportActions.REPLACED({
        caseId,
        seq: chosen.version.seq,
        kind: "edit",
        document: conflict.document,
        caseStatus: chosen.status,
      }),
    );
  } catch (error) {
    logger.error("report: conflict choice failed", { caseId }, error);
    yield put(
      reportActions.SET_STRIP({
        key: "failed",
        tone: "error",
        params: { reasonKey: "network" },
      }),
    );
  }
}

/**
 * @returns The report channel, or `null` without BroadcastChannel.
 */
const openReportChannel = (): BroadcastChannel | null =>
  typeof BroadcastChannel === "undefined"
    ? null
    : new BroadcastChannel(REPORT_CHANNEL_NAME);

/**
 * Announces a report change to the other tabs.
 *
 * @param channel - The channel.
 */
function* announceSaga(channel: BroadcastChannel) {
  yield takeEvery(
    [
      reportActions.POST_VERSION_SUCCEEDED.type,
      reportActions.REPLACED.type,
      reportActions.POST_SIGN_SUCCEEDED.type,
      reportActions.POST_REOPEN_SUCCEEDED.type,
    ],
    function* () {
      const report: ReportState = yield select(selectReportState);
      if (!report.data.caseId || !report.ui.mounted) return;
      const message: ReportChangeMessage = {
        kind: "report-changed",
        caseId: report.data.caseId,
        seq: report.data.baseSeq,
        tabId: TAB_ID,
      };
      channel.postMessage(message);
    },
  );
}

/**
 * Follows changes other tabs announce: a tab of the same case without local changes reloads.
 */
export function* reportChannelSaga() {
  const channel = openReportChannel();
  if (!channel) return;
  yield call(announceSaga, channel);
  const messages: EventChannel<ReportChangeMessage> = eventChannel((emit) => {
    const onMessage = (event: MessageEvent<ReportChangeMessage>) => {
      if (event.data?.kind === "report-changed" && event.data.tabId !== TAB_ID)
        emit(event.data);
    };
    channel.addEventListener("message", onMessage);
    return () => channel.removeEventListener("message", onMessage);
  });
  while (true) {
    const message: ReportChangeMessage = yield take(messages);
    const report: ReportState = yield select(selectReportState);
    if (
      report.ui.mounted &&
      report.data.caseId === message.caseId &&
      !report.data.unsavedDocument &&
      report.ui.save !== "conflict"
    )
      yield put(reportActions.RELOAD({ caseId: message.caseId }));
  }
}
