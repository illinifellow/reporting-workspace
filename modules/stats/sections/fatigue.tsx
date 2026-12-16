/**
 * Fatigue: median time per case by minutes of continuous work, and flags per 100 cases over the
 * same minutes (reopened during hold, laterality warning at Sign, failed validation).
 */
import { formatUiString, useStrings } from "@/modules/i18n";
import { Card } from "@/modules/stats/components/card";
import { SeriesKey } from "@/modules/stats/components/legend";
import { Lines } from "@/modules/stats/components/lines";
import { Stacks } from "@/modules/stats/components/stacks";
import { STATS_CONFIG } from "@/modules/stats/config";
import styles from "@/modules/stats/sections/index.module.scss";
import { LOADING, useViews } from "@/modules/stats/sections/views";
import { resolveStatsStrings } from "@/modules/stats/strings";
import {
  FATIGUE_FLAGS,
  fatiguePoints,
  minuteTicks,
  type FatiguePoint,
} from "@/modules/stats/transforms";

/** Chart heights from config. */
const HEIGHTS = STATS_CONFIG.chart.heights;

/**
 * The continuous-work axis: from 0 to the end of the last bucket, at least `minSpan` (config).
 *
 * @param points - Buckets.
 * @returns The domain.
 */
const frame = (points: FatiguePoint[]): [number, number] => [
  0,
  Math.max(
    STATS_CONFIG.minuteTicks.minSpan,
    ...points.map((point) => point.toMinute),
  ),
];

/** @returns The fatigue sub-screen. */
export const Fatigue = () => {
  const strings = useStrings(resolveStatsStrings);
  const copy = strings.fatigue;
  const { views, range } = useViews("fatigue");
  const fatigue = views.fatigue ?? LOADING;
  const rangeWords = strings.rangeWords[range];
  const common = { failedText: strings.failed, emptyText: strings.empty };
  const span = (point: FatiguePoint) => ({
    from: point.fromMinute,
    to: point.toMinute,
    reads: point.reads,
  });
  return (
    <>
      <Card
        {...common}
        title={copy.speedTitle}
        note={formatUiString(copy.speedNote, { range: rangeWords })}
        view={fatigue}
        height={`${HEIGHTS.lines}px`}
        isEmpty={(value) => value.buckets.every((bucket) => bucket.reads === 0)}
        render={(value) => {
          const points = fatiguePoints(value.buckets, value.bucketMinutes);
          const domain = frame(points);
          const centre = (point: FatiguePoint) =>
            (point.fromMinute + point.toMinute) / 2;
          return (
            <Lines
              series={[
                {
                  id: "median",
                  tone: "data",
                  points: points.map((point) => ({
                    x: centre(point),
                    y: point.minutes,
                  })),
                  endLabel: formatUiString(copy.speedSeries, {
                    range: rangeWords,
                  }),
                },
              ]}
              xDomain={domain}
              xTicks={minuteTicks(domain[1])}
              yTitle={copy.axisPerCase}
              height={HEIGHTS.lines}
              tooltip={(x) => {
                const point = points.find(
                  (candidate) => centre(candidate) === x,
                );
                return point
                  ? formatUiString(copy.tooltip, {
                      ...span(point),
                      minutes: point.minutes.toFixed(1),
                    })
                  : "";
              }}
              ariaLabel={copy.speedTitle}
            />
          );
        }}
      />
      <Card
        {...common}
        title={copy.flagsTitle}
        note={copy.flagsNote}
        view={fatigue}
        height={`${HEIGHTS.stacks}px`}
        isEmpty={(value) => value.buckets.every((bucket) => bucket.reads === 0)}
        legend={FATIGUE_FLAGS.map((flag, index) => (
          <SeriesKey key={flag} series={index + 1} label={copy[flag]} />
        ))}
        render={(value) => {
          const points = fatiguePoints(value.buckets, value.bucketMinutes);
          const domain = frame(points);
          const byKey = new Map(
            points.map((point) => [String(point.fromMinute), point]),
          );
          return (
            <Stacks
              columns={points.map((point) => ({
                key: String(point.fromMinute),
                from: point.fromMinute,
                to: point.toMinute,
                values: FATIGUE_FLAGS.map((flag) => point.rates[flag]),
              }))}
              xDomain={domain}
              xTicks={minuteTicks(domain[1])}
              yTitle={copy.axisPer100}
              xTitle={copy.axisMinutes}
              height={HEIGHTS.stacks}
              describe={(column) => {
                const point = byKey.get(column.key);
                return point
                  ? [
                      formatUiString(copy.flagsTooltip, span(point)),
                      ...FATIGUE_FLAGS.map(
                        (flag) =>
                          `${copy[flag]} ${point.rates[flag].toFixed(1)}`,
                      ),
                    ].join(" · ")
                  : "";
              }}
              ariaLabel={copy.flagsTitle}
            />
          );
        }}
      />
      <p className={styles.footnote}>{copy.footnote}</p>
    </>
  );
};
