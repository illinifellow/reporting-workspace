/**
 * Sagas of the window family.
 *
 * Main window: opens a pane in a real browser window (`window.open`, its own page `/pane/<id>`),
 * keeps the window's handle, raises it when the pane is focused, closes it when the pane is asked
 * back, and learns from the channel when a pane window returns or goes away (`return`, `bye`).
 * After a reload it asks who is still out there (`ping`) and takes back every pane whose window
 * did not answer within the grace time. A window that says `hello` is told the open case, so a
 * pane opened after the case shows it.
 * Pane window: announces itself (`hello`, also in answer to `ping`), says `bye` when it unloads,
 * and obeys `close` and `raise`.
 * Both: mirror the listed store actions to the other windows and apply theirs.
 *
 * Placement: a pane window reports its box when the reader moves or resizes it (`bounds`); the
 * main window remembers it per pane in IndexedDB and opens the pane there next time, on the same
 * screen when the reader allowed the browser to tell the screens (asked on the first pop-out), and
 * at the default size when that place is no longer on any screen.
 */
import type { UnknownAction } from "@reduxjs/toolkit";
import { eventChannel, type EventChannel } from "redux-saga";
import {
  call,
  delay,
  fork,
  put,
  select,
  take,
  takeEvery,
  takeLatest,
} from "redux-saga/effects";
import { caseActions } from "@/modules/case/reducer";
import { selectOpenCaseId } from "@/modules/case/selectors";
import { logger } from "@/modules/logger";
import { statusActions } from "@/modules/status/reducer";
import {
  openWinsyncChannel,
  type WinsyncChannel,
  type WinsyncMessage,
} from "@/modules/winsync/channel";
import {
  isRemoteAction,
  MIRRORED_ACTION_TYPES,
} from "@/modules/winsync/mirrored";
import { winsyncActions, type WindowRole } from "@/modules/winsync/reducer";
import { WORKSTATION_CONFIG } from "@/modules/workstation/config";
import { WINSYNC_CONFIG } from "@/modules/winsync/config";
import {
  isReachable,
  isWindowBounds,
  PLACEMENTS_SETTING_KEY,
  sameBounds,
  windowFeatures,
  type PanePlacements,
  type ScreenArea,
  type WindowBounds,
} from "@/modules/winsync/placement";
import {
  readOwnBounds,
  readScreens,
  readScreensPermission,
  type ScreensPermission,
} from "@/modules/winsync/screens";
import {
  selectPlacements,
  selectScreens,
  selectScreensPermission,
} from "@/modules/winsync/selectors";
import {
  isIndexedDbAvailable,
  readSetting,
  writeSetting,
} from "@/modules/storage";
import { isPaneId, type PaneId } from "@/modules/workstation/panes";
import { workstationActions } from "@/modules/workstation/reducer";
import { selectPoppedPanes } from "@/modules/workstation/selectors";

/** How long a reloaded main window waits for pane windows to answer, ms. */
export const HELLO_GRACE_MS = WINSYNC_CONFIG.helloGraceMs;

/** Handles of the pane windows this main window opened. */
const paneWindows = new Map<PaneId, Window>();

/**
 * Opens a pane's own window.
 *
 * @param pane - The pane.
 * @returns The window, or `null` when the browser blocked it.
 */
export const openPaneWindow = (
  pane: PaneId,
  bounds: WindowBounds | null = null,
): Window | null =>
  window.open(
    `/pane/${pane}`,
    paneWindowName(pane),
    windowFeatures(bounds, WORKSTATION_CONFIG.popout),
  );

/**
 * The browsing-context name of a pane's window: the same name finds the same window again.
 *
 * @param pane - The pane.
 * @returns E.g. `reporting-workspace-viewer`.
 */
export const paneWindowName = (pane: PaneId): string =>
  `reporting-workspace-${pane}`;

/**
 * The live window of a popped pane, found again by its name when this window lost the handle (a
 * reload of the main window keeps the pane window but not the handle). Runs inside the reader's
 * gesture, so the browser lets the window take the focus. A name that leads to a fresh blank
 * window means the pane window is gone: that blank window is closed again.
 *
 * @param pane - The pane.
 * @param alive - Whether the pane window answered on the channel since this window started.
 * @returns The window, or `null` when it is gone.
 */
export const reachPaneWindow = (
  pane: PaneId,
  alive: boolean,
): Window | null => {
  const kept = paneWindows.get(pane);
  if (kept && !kept.closed) return kept;
  if (!alive) return null;
  const found = window.open("", paneWindowName(pane));
  if (!found) return null;
  if (found.location.href === "about:blank") {
    found.close();
    return null;
  }
  paneWindows.set(pane, found);
  return found;
};

/**
 * Where a pane's window opens: its remembered box while that box is still on a screen.
 *
 * @param pane - The pane.
 * @returns The box, or `null` for the default size.
 */
export function* placementOf(pane: PaneId) {
  const placements: PanePlacements = yield select(selectPlacements);
  const screens: ScreenArea[] | null = yield select(selectScreens);
  const bounds = placements[pane];
  return bounds && isReachable(bounds, screens, WINSYNC_CONFIG.placementGrip)
    ? bounds
    : null;
}

/** Reads the remembered placements and, when the permission is already given, the screens. */
function* readPlacementsSaga() {
  if (isIndexedDbAvailable())
    try {
      const stored: unknown = yield call(readSetting, PLACEMENTS_SETTING_KEY);
      const placements = Object.fromEntries(
        Object.entries((stored ?? {}) as Record<string, unknown>).filter(
          ([pane, bounds]) => isPaneId(pane) && isWindowBounds(bounds),
        ),
      ) as PanePlacements;
      yield put(winsyncActions.PLACEMENTS_READ(placements));
    } catch (error) {
      // Memory of where windows were never blocks a pop-out: it opens at the default size.
      logger.warn("pane window placements unreadable", {}, error);
    }
  const permission: ScreensPermission = yield call(readScreensPermission);
  if (permission !== "granted") {
    yield put(winsyncActions.SCREENS_READ({ permission, screens: null }));
    return;
  }
  yield call(askScreensSaga);
}

/** Reads the screens, asking for the permission when it is not decided; a refusal is said once. */
function* askScreensSaga() {
  try {
    const screens: ScreenArea[] = yield call(readScreens);
    yield put(winsyncActions.SCREENS_READ({ permission: "granted", screens }));
  } catch (error) {
    const permission: ScreensPermission = yield call(readScreensPermission);
    yield put(winsyncActions.SCREENS_READ({ permission, screens: null }));
    if (permission === "denied")
      yield put(
        statusActions.POST({
          source: "workstation",
          key: "screensBlocked",
          tone: "warn",
        }),
      );
    else logger.warn("screens unreadable", { permission }, error);
  }
}

/**
 * Writes the placements to IndexedDB.
 *
 * @param placements - Every pane's box.
 */
function* writePlacementsSaga(placements: PanePlacements) {
  if (!isIndexedDbAvailable()) return;
  try {
    yield call(writeSetting, PLACEMENTS_SETTING_KEY, placements);
  } catch (error) {
    logger.error("pane window placements not saved", {}, error);
  }
}

/**
 * Turns the channel into a saga channel of messages.
 *
 * @param channel - The joined channel.
 * @returns The saga channel.
 */
const messagesOf = (channel: WinsyncChannel): EventChannel<WinsyncMessage> =>
  eventChannel((emit) => channel.listen(emit));

/** Sends mirrored actions made here to the other windows. */
function* mirrorOutSaga(channel: WinsyncChannel) {
  yield takeEvery(
    MIRRORED_ACTION_TYPES as string[],
    function* (action: UnknownAction) {
      if (!isRemoteAction(action))
        yield call(channel.post, { kind: "action", action });
    },
  );
}

/**
 * Applies an action mirrored from another window.
 *
 * @param action - The action.
 */
function* applyRemoteAction(action: UnknownAction) {
  if (!MIRRORED_ACTION_TYPES.includes(action.type)) return;
  yield put({ ...action, meta: { remote: true } });
}

/** The main window's role. */
function* mainSaga(channel: WinsyncChannel) {
  const messages = messagesOf(channel);
  /** Panes whose window answered on the channel since this window started. */
  const seen = new Set<PaneId>();
  yield takeEvery(
    workstationActions.POP_OUT.type,
    function* (action: ReturnType<typeof workstationActions.POP_OUT>) {
      const pane = action.payload;
      const bounds: WindowBounds | null = yield call(placementOf, pane);
      const opened: Window | null = yield call(openPaneWindow, pane, bounds);
      if (!opened) {
        yield put(
          statusActions.POST({
            source: "workstation",
            key: "popupBlocked",
            tone: "warn",
          }),
        );
        return;
      }
      paneWindows.set(pane, opened);
      const permission: ScreensPermission | null = yield select(
        selectScreensPermission,
      );
      // The pop-out is the reader's gesture: the one moment the browser lets the question be asked.
      if (permission === "prompt") yield fork(askScreensSaga);
      yield put(workstationActions.PANE_POPPED(pane));
      yield put(
        statusActions.POST({
          source: "workstation",
          key: "panePopped",
          params: { paneKey: pane },
        }),
      );
    },
  );
  yield takeEvery(
    workstationActions.RETURN_PANE.type,
    function* (action: ReturnType<typeof workstationActions.RETURN_PANE>) {
      const pane = action.payload;
      yield call(channel.post, { kind: "close", pane });
      paneWindows.get(pane)?.close();
      paneWindows.delete(pane);
      yield put(workstationActions.PANE_RETURNED(pane));
      yield put(
        statusActions.POST({
          source: "workstation",
          key: "paneReturned",
          params: { paneKey: pane },
        }),
      );
    },
  );
  yield takeEvery(
    workstationActions.FOCUS_PANE.type,
    function* (action: ReturnType<typeof workstationActions.FOCUS_PANE>) {
      const pane = action.payload;
      const popped: PaneId[] = yield select(selectPoppedPanes);
      if (!popped.includes(pane)) return;
      const handle: Window | null = yield call(
        reachPaneWindow,
        pane,
        seen.has(pane),
      );
      if (handle) {
        handle.focus();
        yield call(channel.post, { kind: "raise", pane });
        return;
      }
      // The window is gone without saying so: the pane comes back to the workspace.
      paneWindows.delete(pane);
      yield put(workstationActions.PANE_RETURNED(pane));
    },
  );
  yield fork(readPlacementsSaga);
  yield takeEvery(winsyncActions.FORGET_PLACEMENTS.type, function* () {
    yield call(writePlacementsSaga, {});
  });
  yield fork(function* () {
    yield take(workstationActions.READ_SHELL_SUCCESS.type);
    const popped: PaneId[] = yield select(selectPoppedPanes);
    if (!popped.length) return;
    seen.clear();
    yield call(channel.post, { kind: "ping" });
    yield delay(HELLO_GRACE_MS);
    for (const pane of popped)
      if (!seen.has(pane)) yield put(workstationActions.PANE_RETURNED(pane));
  });
  while (true) {
    const message: WinsyncMessage = yield take(messages);
    if (message.kind === "action")
      yield call(applyRemoteAction, message.action);
    else if (message.kind === "hello") {
      seen.add(message.pane);
      // A window that says hello shows what this one shows: the open case, or none.
      const openCaseId: string | null = yield select(selectOpenCaseId);
      yield call(channel.post, {
        kind: "action",
        action: openCaseId
          ? caseActions.OPENED({ id: openCaseId })
          : caseActions.CLOSED(),
      });
    } else if (message.kind === "return")
      yield put(workstationActions.RETURN_PANE(message.pane));
    else if (message.kind === "bounds" && isWindowBounds(message.bounds)) {
      yield put(
        winsyncActions.PLACEMENT_CHANGED({
          pane: message.pane,
          bounds: message.bounds,
        }),
      );
      yield call(writePlacementsSaga, yield select(selectPlacements));
    } else if (message.kind === "bye") {
      const popped: PaneId[] = yield select(selectPoppedPanes);
      if (popped.includes(message.pane)) {
        paneWindows.delete(message.pane);
        yield put(workstationActions.PANE_RETURNED(message.pane));
        yield put(
          statusActions.POST({
            source: "workstation",
            key: "paneReturned",
            params: { paneKey: message.pane },
          }),
        );
      }
    }
  }
}

/**
 * Tells the main window where this pane window is whenever the reader moved or resized it.
 *
 * @param channel - The joined channel.
 * @param pane - This window's pane.
 */
function* reportBoundsSaga(channel: WinsyncChannel, pane: PaneId) {
  let reported: WindowBounds | undefined;
  while (true) {
    yield delay(WINSYNC_CONFIG.placementPollMs);
    const bounds: WindowBounds = yield call(readOwnBounds);
    if (sameBounds(bounds, reported)) continue;
    reported = bounds;
    yield call(channel.post, { kind: "bounds", pane, bounds });
  }
}

/** A pane window's role. */
function* paneSaga(channel: WinsyncChannel, pane: PaneId) {
  const messages = messagesOf(channel);
  yield call(channel.post, { kind: "hello", pane });
  yield fork(reportBoundsSaga, channel, pane);
  const sayBye = () => {
    channel.post({ kind: "bounds", pane, bounds: readOwnBounds() });
    channel.post({ kind: "bye", pane });
  };
  window.addEventListener("pagehide", sayBye);
  while (true) {
    const message: WinsyncMessage = yield take(messages);
    if (message.kind === "action")
      yield call(applyRemoteAction, message.action);
    else if (message.kind === "ping")
      yield call(channel.post, { kind: "hello", pane });
    else if (message.kind === "close" && message.pane === pane) {
      window.removeEventListener("pagehide", sayBye);
      window.close();
    } else if (message.kind === "raise" && message.pane === pane)
      window.focus();
  }
}

/**
 * Runs this window's role once the page names it. A later start (the shell mounted again) replaces
 * the running one and closes its channel, so the window keeps one channel: a second one would hear
 * every action this window mirrors and apply it here again as if another window had sent it.
 *
 * @param action - `winsync/START`.
 */
export function* startSaga(action: ReturnType<typeof winsyncActions.START>) {
  const channel = openWinsyncChannel();
  if (!channel) {
    logger.warn("window family unavailable: no BroadcastChannel");
    return;
  }
  try {
    const role: WindowRole = action.payload;
    yield fork(mirrorOutSaga, channel);
    if (role.kind === "main") yield call(mainSaga, channel);
    else yield call(paneSaga, channel, role.pane);
  } finally {
    channel.close();
  }
}

/**
 * Asks the main window to take a pane back and closes this window.
 *
 * @param pane - This window's pane.
 */
export const returnFromPaneWindow = (pane: PaneId): void => {
  const channel = openWinsyncChannel();
  channel?.post({ kind: "return", pane });
  channel?.close();
  window.close();
};

/**
 * Effects the module starts.
 *
 * @returns The watchers.
 */
export const winsyncEffects = () => [
  takeLatest(winsyncActions.START.type, startSaga),
];
