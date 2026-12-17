/**
 * The `stats` slice and its view selector. Breaks if a chart shows data read for another period
 * (stale numbers under a new period), drops held data while it refreshes, or hides a failure behind
 * an endless skeleton.
 */
import { statsActions, statsSlice } from "@/modules/stats/reducer";
import { selectStatsView } from "@/modules/stats/selectors";
import type { StatsWorkload } from "@/modules/stats/services";
import type { RootState } from "@/store/state";

const WORKLOAD: StatsWorkload = {
  range: { from: "2026-11-17", to: "2026-12-16", timeZone: "UTC" },
  days: [],
  rollups: [{ date: "2026-12-16", casesSigned: 3, activeMs: 1_200_000 }],
  weeks: [{ key: "2026-12-14", reads: 3, activeMs: 1_200_000 }],
  hours: Array.from({ length: 24 }, (_, hour) => (hour === 9 ? 3 : 0)),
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
      statsActions.GET({ kind: "workload", key: "month" }),
      statsActions.GET_SUCCEEDED({
        kind: "workload",
        key: "month",
        value: WORKLOAD,
      }),
    );
    expect(selectStatsView(state, "workload", "month")).toEqual({
      status: "ready",
      value: WORKLOAD,
    });
    expect(selectStatsView(state, "workload", "week")).toEqual({
      status: "loading",
    });
  });

  it("keeps held data on screen while the same period refreshes", () => {
    const state = stateAfter(
      statsActions.GET_SUCCEEDED({
        kind: "workload",
        key: "month",
        value: WORKLOAD,
      }),
      statsActions.GET({ kind: "workload", key: "month" }),
    );
    expect(selectStatsView(state, "workload", "month").status).toBe("ready");
  });

  it("reports a failed read instead of loading forever", () => {
    const state = stateAfter(
      statsActions.GET({ kind: "speed", key: "month" }),
      statsActions.GET_FAILED({ kind: "speed", error: "NETWORK" }),
    );
    expect(selectStatsView(state, "speed", "month")).toEqual({
      status: "failed",
    });
  });

  it("remembers the sub-screen and the period", () => {
    const state = stateAfter(
      statsActions.OPEN_SECTION("reporting"),
      statsActions.SET_RANGE("6months"),
    );
    expect(state.stats.ui).toMatchObject({
      section: "reporting",
      range: "6months",
    });
  });
});
