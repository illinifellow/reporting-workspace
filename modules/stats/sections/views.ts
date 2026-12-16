/**
 * The answers one sub-screen draws, each as a {@link StatsView} for the key the screen needs now
 * (the same keys the load saga reads, so a chart shows exactly what was loaded for it), and the
 * filled-string helper every caption and tooltip uses: words in the text face, values in mono.
 */
import { createElement, type ReactNode } from "react";
import { shallowEqual } from "react-redux";
import { ValueText } from "@/modules/i18n";
import type { StatsSection } from "@/modules/stats/config";
import { selectStatsView, type StatsView } from "@/modules/stats/selectors";
import type { StatsData, StatsKind } from "@/modules/stats/services";
import { localDate, sectionRequests } from "@/modules/stats/transforms";
import { useAppSelector } from "@/store/hooks";

/** Views of a sub-screen by kind (only the kinds it loads are present). */
export type SectionViews = Partial<{
  [TKind in StatsKind]: StatsView<StatsData[TKind]>;
}>;

/**
 * @param section - The sub-screen.
 * @returns Its views and the key of each (the period, or today's date for `bouts`).
 */
export const useViews = (section: StatsSection) => {
  const range = useAppSelector((state) =>
    section === "today" ? "today" : state.stats.ui.range,
  );
  const requests = sectionRequests(section, range, localDate(new Date()));
  const views = useAppSelector(
    (state) =>
      Object.fromEntries(
        requests.map(({ kind, key }) => [
          kind,
          selectStatsView(state, kind, key),
        ]),
      ) as SectionViews,
    (a, b) =>
      Object.keys(a).every((kind) =>
        shallowEqual(
          a[kind as StatsKind] as object,
          b[kind as StatsKind] as object,
        ),
      ),
  );
  return { views, range };
};

/** A view that is still loading (a kind the sub-screen does not load never renders). */
export const LOADING = { status: "loading" } as const;

/**
 * A filled UI string whose values (numbers, dates, times, counts) are set in the mono face.
 *
 * @param template - Text with `{placeholder}` marks.
 * @param values - Values by placeholder name.
 * @returns The rendered runs.
 */
export const valueText = (
  template: string,
  values: Record<string, string | number>,
): ReactNode => createElement(ValueText, { template, values });
