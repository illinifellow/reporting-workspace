/**
 * The OHIF bridge: the only path between the viewers and the rest of the workspace.
 *
 * - Case: `case/OPENED` reads the case's studies (`GET /api/cases/{id}`) and level maps
 *   (`GET /api/cases/{id}/level-maps`, caption data of key images) into the `viewer` slice;
 *   `case/CLOSED` clears them.
 * - OHIF → Redux: every viewer instance listed in the registry (`instances.ts`) has its events
 *   turned into `viewer/*` actions (series loaded, viewport activated, image changed, errors); an
 *   error also reaches the status bar and the log.
 * - Redux → OHIF: `viewer/RUN` runs on the named or the active viewer; a viewer's own study is hung
 *   by the reader's layout and series order once its series have settled, and again whenever OHIF
 *   runs its own hanging protocol over it; the case's studies are published to the viewers' series
 *   panels (`caseStudies.ts`); focusing a viewer pane makes its viewer the active one; the "Add key image" buttons over the viewports follow the command's availability;
 *   `keyImage/CAPTURE_REQUESTED` captures the named (pressed or dragged) or the active viewport and
 *   answers `keyImage/CAPTURED` or `keyImage/CAPTURE_FAILED`; `viewer/COMPARE_REQUESTED` (the
 *   `viewer.compare` commands) hangs the chosen prior beside the target, or stops comparing.
 */
import type { UnknownAction } from "@reduxjs/toolkit";
import {
  buffers,
  eventChannel,
  type EventChannel,
  type Task,
} from "redux-saga";
import {
  type ForkEffect,
  call,
  cancel,
  delay,
  fork,
  put,
  select,
  take,
  takeEvery,
  takeLatest,
} from "redux-saga/effects";
import { caseActions } from "@/modules/case/reducer";
import { commandActions } from "@/modules/command/reducer";
import { selectCommandBlock } from "@/modules/command/selectors";
import { resolveCommandStrings } from "@/modules/command/strings";
import { DEFAULT_LOCALE } from "@/modules/i18n";
import { apiRequest } from "@/modules/http";
import { keyImageActions } from "@/modules/keyimage/reducer";
import { logger } from "@/modules/logger";
import { publishCaseStudies } from "@/modules/ohifext/caseStudies";
import { KEY_IMAGE_COMMAND_ID } from "@/modules/ohifext/commands";
import { OHIFEXT_CONFIG } from "@/modules/ohifext/config";
import {
  CaptureError,
  type CapturedFrame,
  type ViewerEvent,
  type ViewerInstanceHandle,
} from "@/modules/ohifext/handle";
import { comparisonPriorOf } from "@/modules/ohifext/comparison";
import { planComparison, planHanging } from "@/modules/ohifext/hanging";
import {
  findInstance,
  watchInstances,
  type InstanceChange,
} from "@/modules/ohifext/instances";
import type { LevelMap } from "@/modules/ohifext/levelmap";
import { gridOfPane, studiesOfPane } from "@/modules/ohifext/panes";
import {
  viewerActions,
  type ViewerInstanceState,
  type ViewerStudy,
} from "@/modules/ohifext/reducer";
import {
  selectActiveInstanceId,
  selectComparePriorUid,
  selectComparing,
  selectLevelMaps,
  selectLevelsVisible,
  selectPriorStudyUids,
  selectViewerInstances,
  selectViewerStudies,
} from "@/modules/ohifext/selectors";
import { SETTINGS_CONFIG, type Preferences } from "@/modules/settings/config";
import { settingsActions } from "@/modules/settings/reducer";
import { selectPreferences } from "@/modules/settings/selectors";
import { statusActions } from "@/modules/status/reducer";
import { toRequestError } from "@/modules/user/sagas";
import { isPaneId, paneFamily, type PaneId } from "@/modules/workstation/panes";
import { workstationActions } from "@/modules/workstation/reducer";
import { runToastAction } from "@/modules/ohifext/toastBridge";

/** A study as `GET /api/cases/{id}` returns it (the fields the viewer reads). */
interface CaseStudyResponse {
  studyInstanceUid: string;
  accession: string;
  studyDate: string;
  description: string;
}

/** The part of `GET /api/cases/{id}` the viewer reads. */
interface CaseDetailResponse {
  target: CaseStudyResponse;
  priors: CaseStudyResponse[];
}

/**
 * The case's studies, target first.
 *
 * @param detail - The case detail.
 * @returns Studies with their role.
 */
export const studiesOfCase = (detail: CaseDetailResponse): ViewerStudy[] => [
  { ...pickStudy(detail.target), role: "target" },
  ...detail.priors.map((study) => ({
    ...pickStudy(study),
    role: "prior" as const,
  })),
];

const pickStudy = ({
  studyInstanceUid,
  accession,
  studyDate,
  description,
}: CaseStudyResponse) => ({
  studyInstanceUid,
  accession,
  studyDate,
  description,
});

/**
 * The action an instance event becomes.
 *
 * @param instanceId - The instance.
 * @param event - Its event.
 * @returns The `viewer/*` action.
 */
export const actionOfEvent = (
  instanceId: string,
  event: ViewerEvent,
): UnknownAction => {
  switch (event.kind) {
    case "seriesLoaded":
      return viewerActions.SERIES_LOADED({ instanceId, series: event.series });
    case "viewportActivated":
      return viewerActions.VIEWPORT_ACTIVATED({
        instanceId,
        viewportId: event.viewportId,
      });
    case "imageChanged":
      return viewerActions.IMAGE_CHANGED({
        instanceId,
        viewportId: event.viewportId,
        seriesInstanceUid: event.seriesInstanceUid,
        imageIndex: event.imageIndex,
        imageCount: event.imageCount,
      });
    case "painted":
      return viewerActions.INSTANCE_PAINTED({ instanceId });
    case "keyImageRequested":
      return commandActions.INVOKE({
        id: KEY_IMAGE_COMMAND_ID,
        source: "pointer",
        args: { viewport: { instanceId, viewportId: event.viewportId } },
      });
    case "compareRequested":
      return viewerActions.COMPARE_TOGGLED({ instanceId });
    case "protocolApplied":
      return viewerActions.PROTOCOL_APPLIED({ instanceId });
    case "error":
      return viewerActions.ERROR({
        instanceId,
        code: event.code,
        debug: event.debug,
      });
  }
};

/** Reads the open case's studies and level maps. */
function* getCaseSaga(action: ReturnType<typeof caseActions.OPENED>) {
  const caseId = action.payload.id;
  yield put(viewerActions.GET_CASE({ caseId }));
  try {
    const [detail, maps]: [CaseDetailResponse, { levelMaps: LevelMap[] }] =
      yield call(() =>
        Promise.all([
          apiRequest<CaseDetailResponse>(`/api/cases/${caseId}`),
          apiRequest<{ levelMaps: LevelMap[] }>(
            `/api/cases/${caseId}/level-maps`,
          ),
        ]),
      );
    yield put(
      viewerActions.GET_CASE_SUCCESS({
        caseId,
        studies: studiesOfCase(detail),
        levelMaps: maps.levelMaps,
      }),
    );
  } catch (error) {
    logger.error("viewer: case studies could not be read", { caseId }, error);
    yield put(
      viewerActions.GET_CASE_FAILURE({ caseId, error: toRequestError(error) }),
    );
    yield put(
      statusActions.POST({
        source: "viewer",
        key: "viewerCaseFailed",
        tone: "error",
      }),
    );
  }
}

/**
 * Turns an instance's events into a saga channel. Buffered: the instance reports what it already
 * loaded while the channel is being made, before anyone takes from it.
 *
 * @param handle - The instance.
 * @returns The channel; closing it stops listening.
 */
const eventsOf = (handle: ViewerInstanceHandle): EventChannel<ViewerEvent> =>
  eventChannel((emit) => handle.listen(emit), buffers.expanding());

/** Hung studies, `<instanceId>|<studyUid>`: a study is hung once per viewer instance. */
const hung = new Set<string>();

/**
 * Hangs an instance's own study by the reader's layout and series order, once its series settled;
 * while the reader compares, the comparison prior hangs beside it instead (`comparison.ts`), as soon
 * as its series load. Tells the instance whether it can compare at once, before the series settle.
 *
 * @param instanceId - The instance (its pane id).
 * @param again - Hang a study already hung (the compare toggle changed, or OHIF ran its own
 *   hanging protocol over the grid), at once.
 */
function* hangSaga(instanceId: string, again = false) {
  if (!again) {
    yield call(layHangingSaga, instanceId, false, true);
    yield delay(OHIFEXT_CONFIG.hangingSettleMs);
  }
  yield call(layHangingSaga, instanceId, again, false);
}

/**
 * The body of {@link hangSaga}: tells the instance whether it can compare and, unless asked for the
 * toggle only, hangs its study.
 *
 * @param instanceId - The instance (its pane id).
 * @param again - Hang a study already hung.
 * @param toggleOnly - Only show the compare toggle's state, so a press while the series settle
 *   acts on what the reader sees.
 */
function* layHangingSaga(
  instanceId: string,
  again: boolean,
  toggleOnly: boolean,
) {
  const handle = findInstance(instanceId);
  const studies: ViewerStudy[] = yield select(selectViewerStudies);
  const preferences: Preferences = yield select(selectPreferences);
  const instances: Record<string, ViewerInstanceState> = yield select(
    selectViewerInstances,
  );
  const comparing: boolean = yield select(selectComparing);
  const chosenPriorUid: string | null = yield select(selectComparePriorUid);
  if (!handle || !isPaneId(instanceId) || !instances[instanceId]) return;
  const paneStudies = studiesOfPane(
    instanceId,
    studies,
    preferences.viewer.multiviewer,
  );
  const [ownStudy] = paneStudies;
  const chosen = studies.find(
    (study) =>
      study.studyInstanceUid === chosenPriorUid &&
      study.studyInstanceUid !== ownStudy &&
      paneStudies.includes(study.studyInstanceUid),
  );
  const prior =
    chosen ??
    comparisonPriorOf(
      studies.filter((study) => paneStudies.includes(study.studyInstanceUid)),
    );
  handle.showComparison({
    available: prior !== null,
    active: prior !== null && comparing,
  });
  if (toggleOnly) return;
  const seriesOf = (studyUid: string) =>
    instances[instanceId].series.filter(
      (entry) => entry.studyInstanceUid === studyUid,
    );
  const series = seriesOf(ownStudy);
  const key = `${instanceId}|${ownStudy}`;
  if (!ownStudy || (!again && hung.has(key)) || !series.length) return;
  const { seriesOrder } = preferences.viewer;
  const comparison =
    comparing && prior
      ? planComparison(series, seriesOf(prior.studyInstanceUid), seriesOrder)
      : null;
  // While the reader compares and the prior's series have not loaded, the study is hung alone and
  // stays open to the next series load, which brings the prior beside it.
  if (!(comparing && prior && !comparison)) hung.add(key);
  handle.hang(
    comparison ??
      planHanging(
        series,
        gridOfPane(instanceId as PaneId, preferences.viewer),
        seriesOrder,
      ),
  );
}

/** Flips the reader's compare preference on a toggle press; the preference is stored and synced. */
function* compareSaga() {
  const comparing: boolean = yield select(selectComparing);
  yield put(
    settingsActions.SET_PREFERENCE({
      section: "viewer",
      key: "autoCompare",
      value: !comparing,
    }),
  );
}

/** Hangs every running viewer again at once. */
function* hangAgainSaga() {
  const instances: Record<string, ViewerInstanceState> = yield select(
    selectViewerInstances,
  );
  for (const instanceId of Object.keys(instances))
    yield fork(hangSaga, instanceId, true);
}

/**
 * Carries out `viewer.compare` and `viewer.compare.stop`: stores the compare preference when it
 * changes (the preference follower then hangs the viewers again), else hangs them again here so a
 * newly chosen prior shows.
 */
function* compareRequestSaga(
  action: ReturnType<typeof viewerActions.COMPARE_REQUESTED>,
) {
  const comparing: boolean = yield select(selectComparing);
  if (comparing !== action.payload.on)
    yield put(
      settingsActions.SET_PREFERENCE({
        section: "viewer",
        key: "autoCompare",
        value: action.payload.on,
      }),
    );
  else if (action.payload.on) yield call(hangAgainSaga);
}

/**
 * Hangs every viewer again when the compare preference changed (a toggle, the settings screen, a
 * reset, a load from storage); other preference changes leave the hanging alone.
 */
function* compareFollowSaga() {
  let last: boolean = yield select(selectComparing);
  while (true) {
    yield take([
      settingsActions.SET_PREFERENCE.type,
      settingsActions.RESET_PREFERENCES.type,
      settingsActions.READ_PREFERENCES_SUCCESS.type,
    ]);
    const comparing: boolean = yield select(selectComparing);
    if (comparing === last) continue;
    last = comparing;
    yield call(hangAgainSaga);
  }
}

/** Pushes the level maps and the labels switch to one instance, or to all. */
function* pushLevelsSaga(handle?: ViewerInstanceHandle) {
  const maps: Record<string, LevelMap> = yield select(selectLevelMaps);
  const visible: boolean = yield select(selectLevelsVisible);
  const instances: Record<string, ViewerInstanceState> = yield select(
    selectViewerInstances,
  );
  const targets = handle
    ? [handle]
    : Object.keys(instances).flatMap((id) => findInstance(id) ?? []);
  targets.forEach((target) => target.setLevels(maps, visible));
}

/**
 * Why "Add key image" cannot run now, in the reader's words.
 *
 * @returns The reason's copy (its key when the copy has none), or `null` when it can run.
 */
function* keyImageBlockedSaga() {
  const block: string | null = yield select(
    selectCommandBlock,
    KEY_IMAGE_COMMAND_ID,
  );
  return block
    ? (resolveCommandStrings(DEFAULT_LOCALE).reasons[block] ?? block)
    : null;
}

/** Keeps the "Add key image" buttons over the viewports as available as the command. */
function* keyImageBlockFollowSaga() {
  let last: string | null | undefined;
  while (true) {
    yield take("*");
    const reason: string | null = yield call(keyImageBlockedSaga);
    if (reason === last) continue;
    last = reason;
    const instances: Record<string, ViewerInstanceState> = yield select(
      selectViewerInstances,
    );
    Object.keys(instances).forEach((id) =>
      findInstance(id)?.setKeyImageBlocked(reason),
    );
  }
}

/** Follows one instance until it stops. */
function* instanceSaga(handle: ViewerInstanceHandle) {
  const { instanceId } = handle;
  yield put(viewerActions.INSTANCE_STARTED({ instanceId }));
  yield call(pushLevelsSaga, handle);
  const reason: string | null = yield call(keyImageBlockedSaga);
  handle.setKeyImageBlocked(reason);
  const events: EventChannel<ViewerEvent> = yield call(eventsOf, handle);
  let hanging: Task | null = null;
  try {
    while (true) {
      const event: ViewerEvent = yield take(events);
      yield put(actionOfEvent(instanceId, event));
      // New series wait to settle before the hanging; OHIF's own hanging protocol run replaced the
      // reader's hanging, so it is laid again at once.
      if (event.kind === "seriesLoaded" || event.kind === "protocolApplied") {
        if (hanging) yield cancel(hanging);
        const next: Task = yield fork(
          hangSaga,
          instanceId,
          event.kind === "protocolApplied",
        );
        hanging = next;
      }
    }
  } finally {
    events.close();
  }
}

/** Follows the registry: one `instanceSaga` per running viewer. */
function* registrySaga() {
  const changes: EventChannel<InstanceChange> = yield call(() =>
    eventChannel<InstanceChange>(
      (emit) => watchInstances(emit),
      buffers.expanding(),
    ),
  );
  const tasks = new Map<string, Task>();
  while (true) {
    const change: InstanceChange = yield take(changes);
    if (change.kind === "added") {
      const task: Task = yield fork(instanceSaga, change.handle);
      tasks.set(change.handle.instanceId, task);
      continue;
    }
    const task = tasks.get(change.instanceId);
    if (task) yield cancel(task);
    tasks.delete(change.instanceId);
    [...hung]
      .filter((key) => key.startsWith(`${change.instanceId}|`))
      .forEach((key) => hung.delete(key));
    yield put(
      viewerActions.INSTANCE_STOPPED({ instanceId: change.instanceId }),
    );
  }
}

/** Hangs every instance again once the case's studies arrive (series may have come first). */
function* hangAllSaga() {
  const instances: Record<string, ViewerInstanceState> = yield select(
    selectViewerInstances,
  );
  for (const instanceId of Object.keys(instances))
    yield fork(hangSaga, instanceId);
}

/** Runs a `viewer/RUN` on its viewer. */
function* runSaga(action: ReturnType<typeof viewerActions.RUN>) {
  const activeId: string | null = yield select(selectActiveInstanceId);
  const instanceId = action.payload.instanceId ?? activeId;
  const handle = instanceId ? findInstance(instanceId) : undefined;
  if (!handle) return;
  const viewerAction =
    action.payload.action.kind === "layoutNext"
      ? {
          kind: "layoutNext" as const,
          grids: Object.values(SETTINGS_CONFIG.layouts).map(
            ({ rows, columns }) => ({
              rows,
              columns,
            }),
          ),
        }
      : action.payload.action;
  try {
    handle.run(viewerAction);
  } catch (error) {
    yield put(
      viewerActions.ERROR({
        instanceId: handle.instanceId,
        code: "COMMAND_FAILED",
        debug: `${viewerAction.kind}: ${String((error as Error)?.message ?? error)}`,
      }),
    );
  }
}

/** Reports a viewer error in the status bar and the log. */
function* errorSaga(action: ReturnType<typeof viewerActions.ERROR>) {
  logger.error("viewer: OHIF reported a failure", action.payload);
  yield put(
    statusActions.POST({
      source: "viewer",
      key:
        action.payload.code === "IMAGE_LOAD_FAILED"
          ? "viewerImageFailed"
          : "viewerFailed",
      tone: "error",
    }),
  );
}

/** Makes a focused viewer pane's viewer the active one. */
function* focusSaga(action: ReturnType<typeof workstationActions.FOCUS_PANE>) {
  if (paneFamily(action.payload) === "viewer")
    yield put(viewerActions.INSTANCE_FOCUSED({ instanceId: action.payload }));
}

/** Capture failures worth another attempt: the viewport has not drawn its image yet. */
const TRANSIENT_CAPTURE_CODES = new Set(["NO_IMAGE", "RENDER_FAILED"]);

/** Waits before each repeated capture attempt, in ms; its length is the number of repeats. */
const CAPTURE_RETRY_DELAYS_MS = [250, 600, 1200];

/**
 * Captures a key image for the report. A viewport that has no image drawn yet (a slice still loading,
 * a render in flight) is tried again after {@link CAPTURE_RETRY_DELAYS_MS}; any other failure answers
 * at once.
 *
 * @param action - `keyImage/CAPTURE_REQUESTED`.
 */
export function* captureSaga(
  action: ReturnType<typeof keyImageActions.CAPTURE_REQUESTED>,
) {
  const { requestId, target, viewport } = action.payload;
  const activeId: string | null = yield select(selectActiveInstanceId);
  const instanceId = viewport?.instanceId ?? activeId;
  const handle = instanceId ? findInstance(instanceId) : undefined;
  if (!handle) {
    yield put(
      keyImageActions.CAPTURE_FAILED({
        requestId,
        code: "NO_VIEWER",
        debug: `No viewer ${instanceId ?? "is running"} in this window`,
      }),
    );
    return;
  }
  const priorStudyUids: string[] = yield select(selectPriorStudyUids);
  const levelMaps: Record<string, LevelMap> = yield select(selectLevelMaps);
  let attempt = 0;
  try {
    let frame: CapturedFrame | null = null;
    while (!frame) {
      try {
        frame = yield call(handle.capture, viewport?.viewportId, {
          priorStudyUids,
          levelMaps,
        });
      } catch (error) {
        const retryable =
          error instanceof CaptureError &&
          TRANSIENT_CAPTURE_CODES.has(error.code) &&
          attempt < CAPTURE_RETRY_DELAYS_MS.length;
        if (!retryable) throw error;
        logger.warn("viewer: key image capture retried", {
          requestId,
          code: error.code,
          attempt: attempt + 1,
        });
        yield delay(CAPTURE_RETRY_DELAYS_MS[attempt]);
        attempt += 1;
      }
    }
    yield put(
      keyImageActions.CAPTURED({
        requestId,
        target,
        image: {
          blobUrl: URL.createObjectURL(frame.blob),
          mime: "image/webp",
          width: frame.width,
          height: frame.height,
        },
        meta: frame.meta,
      }),
    );
  } catch (error) {
    const code = error instanceof CaptureError ? error.code : "CAPTURE_FAILED";
    const debug = String((error as Error)?.message ?? error);
    logger.error("viewer: key image capture failed", {
      requestId,
      instanceId,
      viewportId: viewport?.viewportId ?? null,
      attempts: attempt + 1,
      code,
      debug,
    });
    yield put(keyImageActions.CAPTURE_FAILED({ requestId, code, debug }));
  }
}

/** Publishes the case's studies to the viewers' series panels whenever they change. */
function* publishStudiesSaga() {
  const studies: ViewerStudy[] = yield select(selectViewerStudies);
  yield call(publishCaseStudies, studies);
}

/**
 * Effects of the bridge, registered once by the root saga.
 *
 * @returns The forked watchers.
 */
export const viewerEffects = (): ForkEffect[] => [
  fork(registrySaga),
  takeLatest(caseActions.OPENED.type, getCaseSaga),
  takeEvery(caseActions.CLOSED.type, function* () {
    yield put(viewerActions.CLEARED());
  }),
  takeEvery(viewerActions.GET_CASE_SUCCESS.type, hangAllSaga),
  takeEvery(
    [
      viewerActions.GET_CASE_SUCCESS.type,
      viewerActions.SET_LEVELS_VISIBLE.type,
      viewerActions.TOGGLE_LEVELS.type,
    ],
    function* () {
      yield call(pushLevelsSaga);
    },
  ),
  takeEvery(
    [
      viewerActions.GET_CASE.type,
      viewerActions.GET_CASE_SUCCESS.type,
      viewerActions.CLEARED.type,
    ],
    publishStudiesSaga,
  ),
  takeEvery(viewerActions.RUN.type, runSaga),
  takeEvery(
    viewerActions.TOAST_ACTION_PRESSED.type,
    function* (action: ReturnType<typeof viewerActions.TOAST_ACTION_PRESSED>) {
      yield call(runToastAction, action.payload.id);
    },
  ),
  takeEvery(viewerActions.COMPARE_TOGGLED.type, compareSaga),
  takeEvery(viewerActions.COMPARE_REQUESTED.type, compareRequestSaga),
  fork(compareFollowSaga),
  fork(keyImageBlockFollowSaga),
  takeEvery(viewerActions.ERROR.type, errorSaga),
  takeEvery(workstationActions.FOCUS_PANE.type, focusSaga),
  takeEvery(keyImageActions.CAPTURE_REQUESTED.type, captureSaga),
];
