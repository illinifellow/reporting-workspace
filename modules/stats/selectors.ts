/**
 * Selectors of the `stats` slice.
 */
import type { StatsData, StatsKind } from "@/modules/stats/services";
import type { RootState } from "@/store/state";

/**
 * @param state - Root state.
 * @returns The open sub-screen.
 */
export const selectStatsSection = (state: RootState) => state.stats.ui.section;

/**
 * @param state - Root state.
 * @returns The chosen period.
 */
export const selectStatsRange = (state: RootState) => state.stats.ui.range;

/** What a chart shows for one answer: the value read for the wanted key, or why there is none. */
export type StatsView<TValue> =
  | { status: "ready"; value: TValue }
  | { status: "loading" }
  | { status: "failed" };

/**
 * One answer for one key: held data for that key is shown even while it refreshes.
 *
 * @param state - Root state.
 * @param kind - Answer kind.
 * @param key - Period or date the chart needs.
 * @returns The view.
 */
export const selectStatsView = <TKind extends StatsKind>(
  state: RootState,
  kind: TKind,
  key: string,
): StatsView<StatsData[TKind]> => {
  const slot = state.stats.data[kind];
  if (slot && slot.key === key)
    return { status: "ready", value: slot.value as StatsData[TKind] };
  return state.stats.requests[kind] === "failure"
    ? { status: "failed" }
    : { status: "loading" };
};
