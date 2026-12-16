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
import type { PaneId } from "@/modules/workstation/panes";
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
export const openPaneWindow = (pane: PaneId): Window | null => {
  const { width, height } = WORKSTATION_CONFIG.popout;
  return window.open(
    `/pane/${pane}`,
    `reporting-workspace-${pane}`,
    `popup,width=${width},height=${height}`,
  );
};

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
  yield takeEvery(
    workstationActions.POP_OUT.type,
    function* (action: ReturnType<typeof workstationActions.POP_OUT>) {
      const pane = action.payload;
      const opened: Window | null = yield call(openPaneWindow, pane);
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
      const popped: PaneId[] = yield select(selectPoppedPanes);
      if (!popped.includes(action.payload)) return;
      const handle = paneWindows.get(action.payload);
      if (handle && !handle.closed) handle.focus();
      else yield call(channel.post, { kind: "raise", pane: action.payload });
    },
  );
  const seen = new Set<PaneId>();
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
      const openCaseId: string | null = yield select(selectOpenCaseId);
      if (openCaseId)
        yield call(channel.post, {
          kind: "action",
          action: caseActions.OPENED({ id: openCaseId }),
        });
    } else if (message.kind === "return")
      yield put(workstationActions.RETURN_PANE(message.pane));
    else if (message.kind === "bye") {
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

/** A pane window's role. */
function* paneSaga(channel: WinsyncChannel, pane: PaneId) {
  const messages = messagesOf(channel);
  yield call(channel.post, { kind: "hello", pane });
  const sayBye = () => channel.post({ kind: "bye", pane });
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
 * Runs this window's role once the page names it.
 *
 * @param action - `winsync/START`.
 */
export function* startSaga(action: ReturnType<typeof winsyncActions.START>) {
  const channel = openWinsyncChannel();
  if (!channel) {
    logger.warn("window family unavailable: no BroadcastChannel");
    return;
  }
  const role: WindowRole = action.payload;
  yield fork(mirrorOutSaga, channel);
  if (role.kind === "main") yield call(mainSaga, channel);
  else yield call(paneSaga, channel, role.pane);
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
  takeEvery(winsyncActions.START.type, startSaga),
];
