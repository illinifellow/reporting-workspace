/**
 * Slower cases: median minutes per case with the spread up to the 90th percentile by number of
 * priors, patient age, region, report length and key images, all on one scale; then cases per week
 * and median minutes per case per week.
 */
import { formatUiString, useStrings } from "@/modules/i18n";
import { Card } from "@/modules/stats/components/card";
import { Ranges } from "@/modules/stats/components/ranges";
import { Trend } from "@/modules/stats/components/trend";
import styles from "@/modules/stats/sections/index.module.scss";
import { LOADING, useViews } from "@/modules/stats/sections/views";
import { STATS_FACTORS } from "@/modules/stats/services";
import { resolveStatsStrings } from "@/modules/stats/strings";
import { STATS_CONFIG } from "@/modules/stats/config";
import {
  dateTicks,
  formatMinutes,
  niceTicks,
  orderGroups,
  shortDate,
  toMinutes,
  weekPoints,
} from "@/modules/stats/transforms";

/** Chart heights from config. */
const HEIGHTS = STATS_CONFIG.chart.heights;

/** @returns The Slower cases sub-screen. */
export const Slower = () => {
  const strings = useStrings(resolveStatsStrings);
  const copy = strings.slower;
  const { views } = useViews("slower");
  const factors = views.factors ?? LOADING;
  const daily = views.daily ?? LOADING;
  const common = { failedText: strings.failed, emptyText: strings.empty };
  const ticks =
    factors.status === "ready"
      ? niceTicks(
          Math.max(
            0,
            ...STATS_FACTORS.flatMap((factor) =>
              factors.value[factor].map((group) =>
                toMinutes(group.p90ActiveMs),
              ),
            ),
          ),
        )
      : [0, 1];
  const extremes = (max: string, min: string) =>
    formatUiString(copy.extremes, { max, min });
  return (
    <>
      <div className={styles.factors}>
        {STATS_FACTORS.map((factor) => (
          <Card
            key={factor}
            {...common}
            title={copy[factor]}
            view={factors}
            height={`${HEIGHTS.factor}px`}
            isEmpty={(value) => value[factor].length === 0}
            render={(value) => (
              <Ranges
                groups={orderGroups(factor, value[factor]).map((group) => ({
                  key: group.group,
                  label: copy.regions[group.group] ?? group.group,
                  caption: `${group.reads} ${group.reads === 1 ? strings.units.case : strings.units.cases}`,
                  shortCaption: String(group.reads),
                  middle: toMinutes(group.medianActiveMs),
                  middleLabel: formatMinutes(group.medianActiveMs),
                  high: toMinutes(group.p90ActiveMs),
                }))}
                ticks={ticks}
                height={HEIGHTS.factor}
                describe={(group) => {
                  const source = value[factor].find(
                    (entry) => entry.group === group.key,
                  );
                  return formatUiString(copy.tooltip, {
                    group: group.label,
                    median: group.middleLabel,
                    p90: formatMinutes(source?.p90ActiveMs ?? 0),
                    reads: source?.reads ?? 0,
                  });
                }}
                ariaLabel={copy[factor]}
              />
            )}
          />
        ))}
      </div>
      <div className={styles.pair}>
        <Card
          {...common}
          title={copy.weeklyCases}
          view={daily}
          height={`${HEIGHTS.trend}px`}
          isEmpty={(value) => value.weeks.length === 0}
          render={(value) => (
            <Trend
              points={weekPoints(value.weeks).map((week) => ({
                date: week.weekStart,
                value: week.reads,
              }))}
              height={HEIGHTS.trend}
              format={(n) => String(Math.round(n))}
              extremes={extremes}
              latestLabel={copy.thisWeek}
              ticksFor={(most) =>
                dateTicks(
                  value.weeks.map((week) => week.weekStart),
                  strings.months,
                  most,
                )
              }
              describe={(point) =>
                `${shortDate(point.date, strings.months)} · ${point.value}`
              }
              ariaLabel={copy.weeklyCases}
            />
          )}
        />
        <Card
          {...common}
          title={copy.weeklyMinutes}
          note={copy.weeklyMinutesNote}
          view={daily}
          height={`${HEIGHTS.trend}px`}
          isEmpty={(value) => value.weeks.length === 0}
          render={(value) => (
            <Trend
              points={weekPoints(value.weeks).map((week) => ({
                date: week.weekStart,
                value: week.minutes,
              }))}
              height={HEIGHTS.trend}
              format={(n) => `${n.toFixed(1)} ${strings.units.min}`}
              extremes={extremes}
              latestLabel={copy.thisWeek}
              ticksFor={(most) =>
                dateTicks(
                  value.weeks.map((week) => week.weekStart),
                  strings.months,
                  most,
                )
              }
              describe={(point) =>
                `${shortDate(point.date, strings.months)} · ${point.value.toFixed(1)} ${strings.units.min}`
              }
              ariaLabel={copy.weeklyMinutes}
            />
          )}
        />
      </div>
    </>
  );
};
