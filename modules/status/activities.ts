/**
 * What runs in the workspace, read off the actions of the modules that run it: every long or
 * background activity (a review, Generate conclusion, a key image upload, a load) starts and ends in
 * the status bar's activity registry (`status/START_ACTIVITY`, `status/FINISH_ACTIVITY`) through one
 * binding here, so a module needs no code of its own to show in the bar. A saga that runs something
 * without such actions starts and finishes it itself (`trackActivity` in `modules/status/sagas.ts`).
 */
import type { UnknownAction } from "@reduxjs/toolkit";
import { assistActions } from "@/modules/assist/reducer";
import { historyActions } from "@/modules/history/reducer";
import { keyImageActions } from "@/modules/keyimage/reducer";
import { viewerActions } from "@/modules/ohifext/reducer";
import type { OutboxItem } from "@/modules/outbox/journal";
import { outboxActions } from "@/modules/outbox/reducer";
import { patientActions } from "@/modules/patient/reducer";
import { reportActions } from "@/modules/report/reducer";
import { settingsActions } from "@/modules/settings/reducer";
import { stateSyncActions } from "@/modules/statesync/reducer";
import { statsActions } from "@/modules/stats/reducer";
import type { StatusActivity, StatusPost } from "@/modules/status/reducer";
import { userActions } from "@/modules/user/reducer";
import { voiceActions } from "@/modules/voice/reducer";
import { worklistActions } from "@/modules/worklist/reducer";

/** One change to the registry an action causes. */
export type ActivityOp =
  | { op: "start"; id: string; key: string }
  | { op: "finish"; id: string; all: boolean; handover?: StatusPost };

/**
 * A binding: the registry changes one action causes, given what runs now.
 *
 * @param action - Any dispatched action.
 * @param running - The registry's activities.
 * @returns The changes, empty when the action is not the binding's.
 */
export type ActivityBinding = (
  action: UnknownAction,
  running: readonly StatusActivity[],
) => ActivityOp[];

/**
 * A binding of one activity to its actions. Any outcome ends the activity outright, not one run of
 * it: a saga taken latest is cancelled without an outcome of its own when the next run starts, and
 * the next run's outcome settles them both, so a cancelled run never leaves the activity behind.
 *
 * @param spec.id - The activity's id.
 * @param spec.key - Its copy key in `strings.yaml` → `activities`.
 * @param spec.start - Action types that start it.
 * @param spec.finish - Action types that end it (success, failure, cancel, a cached answer).
 * @param spec.clear - Action types that end it from outside (a reset, a closed case); none by
 *   default.
 * @param spec.settle - Action types that end one run of reads that run side by side (the rest end
 *   it, or `finish` does once they all settle); none by default.
 * @param spec.outcome - The message an ending action leaves in the bar's status line (what the
 *   activity came to), or `null` for none; none by default (the module posts its own, or a quiet
 *   reload has nothing to say).
 * @returns The binding.
 */
const pair =
  (spec: {
    id: string;
    key: string;
    start: readonly string[];
    finish: readonly string[];
    clear?: readonly string[];
    settle?: readonly string[];
    outcome?: (action: UnknownAction) => StatusPost | null;
  }): ActivityBinding =>
  (action) => {
    if (spec.start.includes(action.type))
      return [{ op: "start", id: spec.id, key: spec.key }];
    if (spec.settle?.includes(action.type))
      return [{ op: "finish", id: spec.id, all: false }];
    if (spec.finish.includes(action.type) || spec.clear?.includes(action.type))
      return [
        {
          op: "finish",
          id: spec.id,
          all: true,
          handover: spec.finish.includes(action.type)
            ? (spec.outcome?.(action) ?? undefined)
            : undefined,
        },
      ];
    return [];
  };

/**
 * An outcome by the ending action: its success copy, else its failure copy.
 *
 * @param source - The posting module.
 * @param succeeded - Action types that mean it worked.
 * @param done - Copy key when it worked.
 * @param failed - Copy key when it did not.
 * @returns The outcome.
 */
const outcomeOf =
  (
    source: string,
    succeeded: readonly string[],
    done: string,
    failed: string,
  ) =>
  (action: UnknownAction): StatusPost =>
    succeeded.includes(action.type)
      ? { source, key: done, tone: "ok" }
      : { source, key: failed, tone: "error" };

/** Prefix of the ids of journal writes in flight. */
const OUTBOX_PREFIX = "outbox.";

/** Copy key of each journal write kind while it is sent; other kinds say they send changes. */
const OUTBOX_KEYS: Readonly<Record<string, string>> = {
  "report.version": "savingReport",
  "report.keyImage": "uploadingKeyImage",
  "report.sign": "signing",
  "report.reopen": "reopening",
  "settings.state": "syncingSettings",
  "voice.utterance": "savingVoiceLog",
};

/**
 * @param action - An outbox action.
 * @returns The items it names (one, or a list), empty for others.
 */
const outboxItemsOf = (action: UnknownAction): OutboxItem[] => {
  const payload = action.payload as
    { item?: OutboxItem; items?: OutboxItem[] } | undefined;
  return payload?.items ?? (payload?.item ? [payload.item] : []);
};

/**
 * Journal writes in flight, one activity per write kind: `SENDING` starts it, its outcome ends it,
 * a finished drain ends every one still shown.
 */
const outboxBinding: ActivityBinding = (action, running) => {
  if (outboxActions.SENDING.match(action)) {
    const { kind } = action.payload.item;
    return [
      {
        op: "start",
        id: `${OUTBOX_PREFIX}${kind}`,
        key: OUTBOX_KEYS[kind] ?? "sendingChanges",
      },
    ];
  }
  if (
    outboxActions.SENT.match(action) ||
    outboxActions.REFUSED.match(action) ||
    outboxActions.RETRYING.match(action) ||
    outboxActions.ABANDONED.match(action) ||
    outboxActions.DEFERRED.match(action) ||
    outboxActions.DROPPED.match(action)
  )
    return outboxItemsOf(action).map((item) => ({
      op: "finish",
      id: `${OUTBOX_PREFIX}${item.kind}`,
      all: true,
      handover:
        item.kind === "report.keyImage" && outboxActions.SENT.match(action)
          ? { source: "report", key: "keyImageUploaded", tone: "ok" }
          : undefined,
    }));
  if (outboxActions.DRAINED.match(action))
    return running
      .filter((activity) => activity.id.startsWith(OUTBOX_PREFIX))
      .map((activity) => ({ op: "finish", id: activity.id, all: true }));
  return [];
};

/**
 * Key image captures, one activity per capture request (the window that asks and the window whose
 * viewer captures each start it; the answer, mirrored to every window, ends it there).
 */
const captureBinding: ActivityBinding = (action) => {
  if (
    keyImageActions.CAPTURE_REQUESTED.match(action) ||
    keyImageActions.CAPTURE_FORWARDED.match(action)
  )
    return [
      {
        op: "start",
        id: `capture.${action.payload.requestId}`,
        key: "capturingKeyImage",
      },
    ];
  if (
    keyImageActions.CAPTURED.match(action) ||
    keyImageActions.CAPTURE_FAILED.match(action)
  )
    return [
      {
        op: "finish",
        id: `capture.${action.payload.requestId}`,
        all: true,
        handover: keyImageActions.CAPTURED.match(action)
          ? { source: "report", key: "keyImageAdded", tone: "ok" }
          : { source: "report", key: "keyImageFailed", tone: "error" },
      },
    ];
  return [];
};

/** Every binding, in no particular order (the bar orders activities by when they started). */
export const ACTIVITY_BINDINGS: readonly ActivityBinding[] = [
  pair({
    id: "review",
    key: "reviewing",
    start: [
      assistActions.POST_REVIEW.type,
      assistActions.AUTO_CHECK_STARTED.type,
    ],
    finish: [
      assistActions.POST_REVIEW_SUCCEEDED.type,
      assistActions.POST_REVIEW_FAILED.type,
      assistActions.AUTO_CHECK_SUCCEEDED.type,
      assistActions.AUTO_CHECK_FAILED.type,
    ],
    clear: [assistActions.RESET.type, reportActions.CLOSED.type],
    outcome: (action) =>
      assistActions.POST_REVIEW_SUCCEEDED.match(action)
        ? {
            source: "report",
            key: "reviewDone",
            params: { count: action.payload.suggestions.length },
            tone: "ok",
          }
        : assistActions.POST_REVIEW_FAILED.match(action)
          ? { source: "report", key: "reviewFailed", tone: "error" }
          : null,
  }),
  pair({
    id: "conclusion",
    key: "generatingConclusion",
    start: [assistActions.POST_CONCLUSION.type],
    finish: [
      assistActions.POST_CONCLUSION_SUCCEEDED.type,
      assistActions.POST_CONCLUSION_FAILED.type,
    ],
    clear: [assistActions.RESET.type, reportActions.CLOSED.type],
    outcome: outcomeOf(
      "report",
      [assistActions.POST_CONCLUSION_SUCCEEDED.type],
      "conclusionDone",
      "conclusionFailed",
    ),
  }),
  pair({
    id: "pdf",
    key: "renderingPdf",
    start: [assistActions.GET_PDF.type],
    finish: [
      assistActions.GET_PDF_SUCCEEDED.type,
      assistActions.GET_PDF_FAILED.type,
    ],
    clear: [assistActions.RESET.type, reportActions.CLOSED.type],
    outcome: outcomeOf(
      "report",
      [assistActions.GET_PDF_SUCCEEDED.type],
      "pdfReady",
      "pdfFailed",
    ),
  }),
  captureBinding,
  pair({
    id: "sign",
    key: "signing",
    start: [reportActions.POST_SIGN.type],
    finish: [
      reportActions.POST_SIGN_SUCCEEDED.type,
      reportActions.POST_SIGN_FAILED.type,
      reportActions.SIGN_QUEUED.type,
      reportActions.SIGN_WITHDRAWN.type,
    ],
    clear: [reportActions.CLOSED.type],
  }),
  pair({
    id: "reopen",
    key: "reopening",
    start: [reportActions.POST_REOPEN.type],
    finish: [
      reportActions.POST_REOPEN_SUCCEEDED.type,
      reportActions.POST_REOPEN_FAILED.type,
    ],
    clear: [reportActions.CLOSED.type],
  }),
  pair({
    id: "studies",
    key: "loadingStudies",
    start: [viewerActions.GET_CASE.type],
    finish: [
      viewerActions.GET_CASE_SUCCESS.type,
      viewerActions.GET_CASE_FAILURE.type,
    ],
    clear: [viewerActions.CLEARED.type],
    outcome: (action) =>
      action.type === viewerActions.GET_CASE_SUCCESS.type
        ? null
        : { source: "status", key: "studiesFailed", tone: "error" },
  }),
  pair({
    id: "versions",
    key: "loadingHistory",
    start: [historyActions.GET_VERSIONS.type],
    finish: [
      historyActions.GET_VERSIONS_SUCCEEDED.type,
      historyActions.GET_VERSIONS_FAILED.type,
    ],
    clear: [historyActions.CLEARED.type],
    outcome: (action) =>
      action.type === historyActions.GET_VERSIONS_SUCCEEDED.type
        ? null
        : { source: "status", key: "historyFailed", tone: "error" },
  }),
  pair({
    id: "version",
    key: "loadingVersion",
    start: [historyActions.SELECT.type],
    finish: [
      historyActions.PREVIEW_LOADED.type,
      historyActions.PREVIEW_FAILED.type,
    ],
    clear: [historyActions.CLOSE_PREVIEW.type, historyActions.CLEARED.type],
  }),
  pair({
    id: "restore",
    key: "restoringVersion",
    start: [historyActions.POST_RESTORE.type],
    finish: [
      historyActions.POST_RESTORE_SUCCEEDED.type,
      historyActions.POST_RESTORE_FAILED.type,
    ],
    clear: [historyActions.CLEARED.type],
  }),
  pair({
    id: "worklist",
    key: "loadingWorklist",
    start: [
      worklistActions.GET_CASES_STARTED.type,
      worklistActions.GET_MORE_CASES_STARTED.type,
    ],
    finish: [
      worklistActions.GET_CASES_SUCCESS.type,
      worklistActions.GET_CASES_FAILURE.type,
      worklistActions.GET_CASES_CANCELLED.type,
      worklistActions.GET_MORE_CASES_SUCCESS.type,
      worklistActions.GET_MORE_CASES_FAILURE.type,
      worklistActions.GET_MORE_CASES_CANCELLED.type,
    ],
  }),
  pair({
    id: "patient",
    key: "loadingPatient",
    start: [patientActions.GET_INFO.type],
    finish: [
      patientActions.GET_INFO_SUCCESS.type,
      patientActions.GET_INFO_FAILURE.type,
    ],
  }),
  pair({
    id: "stats",
    key: "loadingStats",
    // Reads run side by side (the open screen's, the day's pace after a sign): each settles its
    // run, and a finished screen load ends every run a cancelled load left behind.
    start: [statsActions.GET.type],
    settle: [statsActions.GET_SUCCEEDED.type, statsActions.GET_FAILED.type],
    finish: [statsActions.LOADED.type],
    clear: [statsActions.CLEARED.type],
  }),
  pair({
    id: "preferences",
    key: "loadingSettings",
    start: [settingsActions.READ_PREFERENCES.type],
    finish: [
      settingsActions.READ_PREFERENCES_SUCCESS.type,
      settingsActions.READ_PREFERENCES_FAILURE.type,
    ],
  }),
  pair({
    id: "hydrate",
    key: "syncingSettings",
    start: [stateSyncActions.HYDRATE.type],
    finish: [
      stateSyncActions.HYDRATE_SUCCESS.type,
      stateSyncActions.HYDRATE_FAILURE.type,
    ],
  }),
  pair({
    id: "localReset",
    key: "resetting",
    start: [settingsActions.RESET.type],
    finish: [settingsActions.RESET_SETTLED.type],
  }),
  pair({
    id: "demoReset",
    key: "resettingDemo",
    start: [settingsActions.RESET_DEMO.type],
    finish: [
      settingsActions.RESET_DEMO_SUCCESS.type,
      settingsActions.RESET_DEMO_FAILURE.type,
    ],
    outcome: outcomeOf(
      "status",
      [settingsActions.RESET_DEMO_SUCCESS.type],
      "demoReset",
      "demoResetFailed",
    ),
  }),
  pair({
    id: "profile",
    key: "savingProfile",
    start: [userActions.PATCH_PROFILE.type],
    finish: [
      userActions.PATCH_PROFILE_SUCCESS.type,
      userActions.PATCH_PROFILE_FAILURE.type,
    ],
    outcome: outcomeOf(
      "status",
      [userActions.PATCH_PROFILE_SUCCESS.type],
      "profileSaved",
      "profileFailed",
    ),
  }),
  pair({
    id: "signOut",
    key: "signingOut",
    start: [userActions.DELETE_SESSION.type],
    finish: [
      userActions.DELETE_SESSION_SUCCESS.type,
      userActions.DELETE_SESSION_FAILURE.type,
    ],
  }),
  pair({
    id: "microphone",
    key: "startingMicrophone",
    start: [voiceActions.LISTEN_STARTING.type],
    finish: [
      voiceActions.LISTEN_STARTED.type,
      voiceActions.LISTEN_STOPPED.type,
      voiceActions.LISTEN_FAILED.type,
    ],
  }),
  pair({
    id: "voicePlan",
    key: "understandingVoice",
    start: [voiceActions.PLAN_STARTED.type],
    finish: [voiceActions.PLAN_FINISHED.type, voiceActions.PLAN_FAILED.type],
  }),
  pair({
    id: "voiceLog",
    key: "loadingVoiceLog",
    start: [
      voiceActions.GET_SESSIONS.type,
      voiceActions.GET_SESSION.type,
      voiceActions.GET_OLDER.type,
    ],
    finish: [
      voiceActions.GET_SESSIONS_SUCCEEDED.type,
      voiceActions.GET_SESSIONS_FAILED.type,
      voiceActions.GET_SESSION_SUCCEEDED.type,
      voiceActions.GET_SESSION_FAILED.type,
      voiceActions.GET_OLDER_SUCCEEDED.type,
      voiceActions.GET_OLDER_FAILED.type,
    ],
  }),
  outboxBinding,
];

/**
 * @param action - Any dispatched action.
 * @param running - The registry's activities.
 * @param bindings - Bindings to apply; every binding by default.
 * @returns The registry changes the action causes, in binding order.
 */
export const activityOpsOf = (
  action: UnknownAction,
  running: readonly StatusActivity[],
  bindings: readonly ActivityBinding[] = ACTIVITY_BINDINGS,
): ActivityOp[] => bindings.flatMap((binding) => binding(action, running));
