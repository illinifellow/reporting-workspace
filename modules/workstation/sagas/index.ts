/**
 * Sagas of the workstation shell.
 *
 * - start: when the workspace mounts, load the profile, the saved shell, the preferences, the
 *   shortcut overrides and the worklist, and join the window family as the main window;
 * - shell: read the saved arrangement, closed and popped panes from IndexedDB, and write them
 *   back (debounced) after every change;
 * - focus: focusing a pane first makes it reachable — a closed pane is shown, a minified one is
 *   expanded (not in a narrow window, where the fold follows the focus), a popped one is raised
 *   (winsync);
 * - close: closing the focused pane hands the focus to the next open pane, and says so;
 * - narrow: the window's width against `narrowWidth`.
 */
import { eventChannel } from "redux-saga";
import {
  call,
  debounce,
  fork,
  put,
  select,
  take,
  takeEvery,
  takeLatest,
} from "redux-saga/effects";
import { logger } from "@/modules/logger";
import { settingsActions } from "@/modules/settings/reducer";
import { shortcutsActions } from "@/modules/shortcuts/reducer";
import { statusActions } from "@/modules/status/reducer";
import { isIndexedDbAvailable, readSetting } from "@/modules/storage";
import { userActions } from "@/modules/user/reducer";
import { winsyncActions } from "@/modules/winsync/reducer";
import { worklistActions } from "@/modules/worklist/reducer";
import { WORKSTATION_CONFIG } from "@/modules/workstation/config";
import { isPaneId, PANE_IDS, type PaneId } from "@/modules/workstation/panes";
import {
  workstationActions,
  type SavedWorkstation,
} from "@/modules/workstation/reducer";
import type { DockState } from "@/modules/dock/types";
import type { RootState } from "@/store/state";
import { writeSyncedSaga } from "@/modules/statesync";
import { hydrateSaga } from "@/modules/statesync/sagas";

/** IndexedDB key of the saved shell. */
export const SHELL_SETTING_KEY = "workstation.shell";

/**
 * Keeps what is usable of a stored shell.
 *
 * @param stored - What IndexedDB returned.
 * @returns The saved shell, or `null` when nothing usable was stored.
 */
export const parseSavedShell = (stored: unknown): SavedWorkstation | null => {
  if (typeof stored !== "object" || stored === null) return null;
  const { layout, closed, popped } = stored as Record<string, unknown>;
  const panes = (value: unknown): PaneId[] =>
    Array.isArray(value) ? value.filter(isPaneId) : [];
  const usableLayout =
    typeof layout === "object" &&
    layout !== null &&
    typeof (layout as { root?: { kind?: unknown } }).root?.kind === "string"
      ? (layout as DockState)
      : null;
  return { layout: usableLayout, closed: panes(closed), popped: panes(popped) };
};

/** Loads what the shell needs when the workspace mounts. */
export function* startSaga() {
  yield fork(function* () {
    const loaded: ReturnType<typeof userActions.GET_ME_SUCCESS> = yield take(
      userActions.GET_ME_SUCCESS.type,
    );
    yield put(
      statusActions.POST({
        source: "workstation",
        key: "signedIn",
        params: { name: loaded.payload.user.displayName },
        tone: "ok",
      }),
    );
  });
  yield put(userActions.GET_ME());
  // The synced keys are brought in line with the server before any of them is read; the dock
  // keeps its loading sketch until the shell is read.
  yield call(hydrateSaga);
  yield put(settingsActions.READ_PREFERENCES());
  yield put(shortcutsActions.READ_OVERRIDES());
  yield put(winsyncActions.START({ kind: "main" }));
  yield put(workstationActions.READ_SHELL());
  yield put(worklistActions.START());
}

/** Reads the saved shell. */
export function* readShellSaga() {
  if (!isIndexedDbAvailable()) {
    yield put(workstationActions.READ_SHELL_SUCCESS(null));
    return;
  }
  try {
    const stored: unknown = yield call(readSetting, SHELL_SETTING_KEY);
    yield put(workstationActions.READ_SHELL_SUCCESS(parseSavedShell(stored)));
  } catch (error) {
    logger.error("workstation shell read failed", {}, error);
    yield put(workstationActions.READ_SHELL_FAILURE(null));
  }
}

/** Writes the shell after a change. */
export function* writeShellSaga() {
  const { layout, closed, popped, hydrated } = yield select(
    (state: RootState) => state.workstation.data,
  );
  if (!hydrated || !isIndexedDbAvailable()) return;
  try {
    yield call(writeSyncedSaga, SHELL_SETTING_KEY, { layout, closed, popped });
    yield put(workstationActions.WRITE_SHELL_SUCCESS());
  } catch (error) {
    logger.error("workstation shell write failed", {}, error);
    yield put(workstationActions.WRITE_SHELL_FAILURE(null));
  }
}

/**
 * Makes a focused pane reachable.
 *
 * @param action - `workstation/FOCUS_PANE`.
 */
export function* revealSaga(
  action: ReturnType<typeof workstationActions.FOCUS_PANE>,
) {
  const pane = action.payload;
  const { closed, folded } = yield select(
    (state: RootState) => state.workstation.data,
  );
  const narrow: boolean = yield select(
    (state: RootState) => state.workstation.ui.narrow,
  );
  if (closed.includes(pane)) yield put(workstationActions.SHOW_PANE(pane));
  else if (folded.includes(pane) && !narrow)
    yield put(workstationActions.FOLD_PANE({ pane, kind: "expand" }));
}

/**
 * After a pane closes: move the focus off it and say how to bring it back.
 *
 * @param action - `workstation/CLOSE_PANE`.
 */
export function* closeSaga(
  action: ReturnType<typeof workstationActions.CLOSE_PANE>,
) {
  const pane = action.payload;
  const { focused } = yield select((state: RootState) => state.workstation.ui);
  const closed: PaneId[] = yield select(
    (state: RootState) => state.workstation.data.closed,
  );
  if (focused === pane) {
    const next = PANE_IDS.find((candidate) => !closed.includes(candidate));
    if (next) yield put(workstationActions.FOCUS_PANE(next));
  }
  yield put(
    statusActions.POST({
      source: "workstation",
      key: "paneClosed",
      params: { paneKey: pane },
    }),
  );
}

/** Follows the window's width. */
export function* narrowSaga() {
  if (typeof window === "undefined") return;
  const widths = eventChannel<number>((emit) => {
    const report = () => emit(window.innerWidth);
    window.addEventListener("resize", report);
    return () => window.removeEventListener("resize", report);
  });
  let last: boolean | null = null;
  let width = window.innerWidth;
  while (true) {
    const narrow = width < WORKSTATION_CONFIG.narrowWidth;
    if (narrow !== last) {
      last = narrow;
      yield put(workstationActions.SET_NARROW(narrow));
    }
    width = yield take(widths);
  }
}

/**
 * Effects the module starts.
 *
 * @returns The watchers.
 */
export const workstationEffects = () => [
  takeLatest(workstationActions.START.type, startSaga),
  takeLatest(workstationActions.START.type, narrowSaga),
  takeLatest(workstationActions.READ_SHELL.type, readShellSaga),
  debounce(
    WORKSTATION_CONFIG.saveDelayMs,
    [
      workstationActions.LAYOUT_CHANGED.type,
      workstationActions.CLOSE_PANE.type,
      workstationActions.SHOW_PANE.type,
      workstationActions.PANE_POPPED.type,
      workstationActions.PANE_RETURNED.type,
      workstationActions.RESET_LAYOUT.type,
    ],
    writeShellSaga,
  ),
  takeEvery(workstationActions.FOCUS_PANE.type, revealSaga),
  takeEvery(workstationActions.CLOSE_PANE.type, closeSaga),
  takeEvery(workstationActions.RESET_LAYOUT.type, function* () {
    yield put(
      statusActions.POST({
        source: "workstation",
        key: "layoutReset",
        tone: "ok",
      }),
    );
  }),
];
