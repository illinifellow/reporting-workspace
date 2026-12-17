/**
 * @file Panes asking for attention: the slice, its selectors and the sagas that mark and clear.
 *
 * Fails when a pane in sight gets marked, when a closed or collapsed pane stays unmarked, when a
 * mark survives the pane coming into sight or being focused, or when clearing one pane drops
 * another's mark.
 */
import { runSaga, stdChannel } from "redux-saga";
import { all } from "redux-saga/effects";
import type { UnknownAction } from "@reduxjs/toolkit";
import {
  ATTENTION_INITIAL_STATE,
  attentionActions,
  attentionSlice,
} from "@/modules/attention/reducer";
import { attentionEffects } from "@/modules/attention/sagas";
import {
  selectPaneAttention,
  selectPaneInSight,
} from "@/modules/attention/selectors";
import {
  WORKSTATION_INITIAL_STATE,
  workstationActions,
  workstationSlice,
} from "@/modules/workstation/reducer";
import type { RootState } from "@/store/state";

/**
 * Runs the attention watchers against the real attention and workstation reducers.
 *
 * @param closed - Panes closed at the start.
 * @returns The state reader and a dispatcher.
 */
const startAttention = (closed: string[] = []) => {
  const channel = stdChannel<UnknownAction>();
  let state = {
    attention: ATTENTION_INITIAL_STATE,
    workstation: {
      ...WORKSTATION_INITIAL_STATE,
      data: { ...WORKSTATION_INITIAL_STATE.data, closed },
    },
  } as unknown as RootState;
  const dispatch = (action: UnknownAction) => {
    state = {
      ...state,
      attention: attentionSlice.reducer(state.attention, action),
      workstation: workstationSlice.reducer(state.workstation, action),
    };
    channel.put(action);
  };
  runSaga({ channel, dispatch, getState: () => state }, function* () {
    yield all(attentionEffects());
  });
  return { state: () => state, dispatch };
};

const raiseOnReport = attentionActions.RAISE_ATTENTION({
  pane: "report",
  reason: "checkFindings",
});

describe("attention slice", () => {
  /** Marking and clearing touch only their own pane; fails when a clear drops a neighbour. */
  it("marks and clears one pane at a time", () => {
    let state = attentionSlice.reducer(
      ATTENTION_INITIAL_STATE,
      attentionActions.MARK_ATTENTION({
        pane: "report",
        reason: "checkFindings",
      }),
    );
    state = attentionSlice.reducer(
      state,
      attentionActions.MARK_ATTENTION({
        pane: "voice",
        reason: "checkFindings",
      }),
    );
    state = attentionSlice.reducer(
      state,
      attentionActions.CLEAR_ATTENTION({ pane: "voice" }),
    );
    expect(state.data.marks).toEqual({ report: "checkFindings" });
  });

  /** A raise alone changes nothing: only the saga, knowing what is in sight, marks. */
  it("leaves the marks alone on a bare raise", () => {
    expect(attentionSlice.reducer(ATTENTION_INITIAL_STATE, raiseOnReport)).toBe(
      ATTENTION_INITIAL_STATE,
    );
  });
});

describe("attention selectors", () => {
  /** In sight means shown and not minified; fails when a closed or collapsed pane counts. */
  it("tells a pane in sight from a closed or collapsed one", () => {
    const { state, dispatch } = startAttention(["voice"]);
    dispatch(workstationActions.SET_FOLDED(["viewer"]));
    expect(selectPaneInSight(state(), "report")).toBe(true);
    expect(selectPaneInSight(state(), "viewer")).toBe(false);
    expect(selectPaneInSight(state(), "voice")).toBe(false);
    expect(selectPaneAttention(state(), "report")).toBeNull();
  });
});

describe("attention sagas", () => {
  /** A pane the reader sees is never marked; fails when the open report gets a dot or a pulse. */
  it("ignores a raise for a pane in sight", () => {
    const { state, dispatch } = startAttention();
    dispatch(raiseOnReport);
    expect(selectPaneAttention(state(), "report")).toBeNull();
  });

  /** A collapsed pane is marked and loses the mark once unfolded. */
  it("marks a collapsed pane and clears it when the pane unfolds", () => {
    const { state, dispatch } = startAttention();
    dispatch(workstationActions.SET_FOLDED(["report"]));
    dispatch(raiseOnReport);
    expect(selectPaneAttention(state(), "report")).toBe("checkFindings");
    dispatch(workstationActions.SET_FOLDED([]));
    expect(selectPaneAttention(state(), "report")).toBeNull();
  });

  /** A closed pane keeps its mark while it stays closed and loses it once shown. */
  it("marks a closed pane and clears it when the pane is shown", () => {
    const { state, dispatch } = startAttention(["report"]);
    dispatch(raiseOnReport);
    dispatch(workstationActions.SET_FOLDED([]));
    expect(selectPaneAttention(state(), "report")).toBe("checkFindings");
    dispatch(workstationActions.SHOW_PANE("report"));
    expect(selectPaneAttention(state(), "report")).toBeNull();
  });

  /** Shown into a minified place, the pane keeps its mark: its rail now pulses instead. */
  it("keeps the mark of a pane shown onto a rail", () => {
    const { state, dispatch } = startAttention(["report"]);
    dispatch(raiseOnReport);
    dispatch(workstationActions.SET_FOLDED(["report"]));
    dispatch(workstationActions.SHOW_PANE("report"));
    expect(selectPaneAttention(state(), "report")).toBe("checkFindings");
  });

  /** Focusing a marked pane clears it at once, before anything reveals it. */
  it("clears the mark of a focused pane", () => {
    const { state, dispatch } = startAttention(["report"]);
    dispatch(raiseOnReport);
    dispatch(workstationActions.FOCUS_PANE("report"));
    expect(selectPaneAttention(state(), "report")).toBeNull();
  });
});
