/**
 * The `stats` slice and its view selector. Breaks if a chart shows data read for another period
 * (stale numbers under a new period), drops held data while it refreshes, or hides a failure behind
 * an endless skeleton.
 */
import { statsActions, statsSlice } from "@/modules/stats/reducer";
import { selectStatsView } from "@/modules/stats/selectors";
import type { StatsHeatmap } from "@/modules/stats/services";
import type { RootState } from "@/store/state";

const HEATMAP: StatsHeatmap = {
  range: { from: "2026-11-17", to: "2026-12-16", timeZone: "UTC" },
  cells: [{ weekday: 1, hour: 9, reads: 3, medianActiveMs: 400_000 }],
};

/**
 * Applies actions to a fresh slice.
 *
 * @param actions - Actions in order.
 * @returns A root state holding only the slice.
 */
const stateAfter = (...actions: Parameters<typeof statsSlice.reducer>[1][]) =>
  ({
    stats: actions.reduce(statsSlice.reducer, statsSlice.getInitialState()),
  }) as unknown as RootState;

describe("stats views", () => {
  it("shows an answer only for the key it was read for", () => {
    const state = stateAfter(
      statsActions.GET({ kind: "heatmap", key: "month" }),
      statsActions.GET_SUCCEEDED({
        kind: "heatmap",
        key: "month",
        value: HEATMAP,
      }),
    );
    expect(selectStatsView(state, "heatmap", "month")).toEqual({
      status: "ready",
      value: HEATMAP,
    });
    expect(selectStatsView(state, "heatmap", "week")).toEqual({
      status: "loading",
    });
  });

  it("keeps held data on screen while the same period refreshes", () => {
    const state = stateAfter(
      statsActions.GET_SUCCEEDED({
        kind: "heatmap",
        key: "month",
        value: HEATMAP,
      }),
      statsActions.GET({ kind: "heatmap", key: "month" }),
    );
    expect(selectStatsView(state, "heatmap", "month").status).toBe("ready");
  });

  it("reports a failed read instead of loading forever", () => {
    const state = stateAfter(
      statsActions.GET({ kind: "fatigue", key: "month" }),
      statsActions.GET_FAILED({ kind: "fatigue", error: "NETWORK" }),
    );
    expect(selectStatsView(state, "fatigue", "month")).toEqual({
      status: "failed",
    });
  });

  it("remembers the sub-screen and the period", () => {
    const state = stateAfter(
      statsActions.OPEN_SECTION("slower"),
      statsActions.SET_RANGE("6months"),
    );
    expect(state.stats.ui).toMatchObject({
      section: "slower",
      range: "6months",
    });
  });
});
