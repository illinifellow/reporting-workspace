/**
 * Speed: was the reader slower, or were the cases heavier? Actual minutes per case against the
 * minutes expected from the reader's own case mix (per day or week), minutes per case by hour of day
 * and by minutes without a break, and what interruptions cost.
 */
import { formatUiString, useStrings } from "@/modules/i18n";
import { Card } from "@/modules/stats/components/card";
import { Lines } from "@/modules/stats/components/lines";
import { Ranges } from "@/modules/stats/components/ranges";
import { Tiles } from "@/modules/stats/components/tiles";
import { STATS_CONFIG } from "@/modules/stats/config";
import styles from "@/modules/stats/sections/index.module.scss";
import { LOADING, useViews, valueText } from "@/modules/stats/sections/views";
import { resolveStatsStrings } from "@/modules/stats/strings";
import {
  clockLabel,
  dateX,
  dayFrame,
  drawnFor,
  formatMinutes,
  hourTicks,
  isThin,
  minuteTicks,
  niceTicks,
  percent,
  seriesTicks,
  shortDate,
  toMinutes,
} from "@/modules/stats/transforms";

/** Chart heights from config. */
const HEIGHTS = STATS_CONFIG.chart.heights;

/** Most labelled ticks on a date axis. */
const MOST_TICKS = STATS_CONFIG.chart.mostDateTicks;

/** @returns The Speed sub-screen. */
export const Speed = () => {
  const strings = useStrings(resolveStatsStrings);
  const copy = strings.speed;
  const { views, range } = useViews("speed");
  const speed = views.speed ?? LOADING;
  const common = { failedText: strings.failed, emptyText: strings.empty };
  const minutes = (ms: number) => formatMinutes(ms);
  return (
    <>
      {speed.status === "ready" && speed.value.sittings.reads > 0 ? (
        <Tiles
          tiles={[
            {
              key: "oneSitting",
              label: copy.oneShare,
              value: `${percent(speed.value.sittings.oneSitting, speed.value.sittings.reads)} ${strings.units.percent}`,
              fill: null,
              mark: null,
              caption: valueText(copy.sittingsCaption, {
                reads: speed.value.sittings.reads,
              }),
            },
            ...(speed.value.sittings.costMs === null
              ? []
              : [
                  {
                    key: "cost",
                    label: copy.cost,
                    value: `+${minutes(speed.value.sittings.costMs)} ${strings.units.min}`,
                    fill: null,
                    mark: null,
                    caption: copy.costCaption,
                  },
                ]),
            {
              key: "idle",
              label: copy.idle,
              value: `${minutes(speed.value.sittings.medianIdleMs)} ${strings.units.min}`,
              fill: null,
              mark: null,
              caption: copy.idleCaption,
            },
          ]}
        />
      ) : null}
      {drawnFor("trend", range) ? (
        <Card
          {...common}
          title={copy.trendTitle}
          note={copy.trendNote}
          view={speed}
          height={`${HEIGHTS.lines}px`}
          isEmpty={(value) => value.series.length === 0}
          render={(value) => {
            const keys = value.series.map((point) => point.key);
            const x = dateX(keys);
            const byX = new Map(
              value.series.map((point) => [x(point.key), point]),
            );
            return (
              <Lines
                series={[
                  {
                    id: "expected",
                    tone: "data",
                    points: value.series.flatMap((point) =>
                      point.medianExpectedMs === null
                        ? []
                        : [
                            {
                              x: x(point.key),
                              y: toMinutes(point.medianExpectedMs),
                            },
                          ],
                    ),
                    endLabel: copy.expected,
                  },
                  {
                    id: "actual",
                    tone: "highlight",
                    points: value.series.map((point) => ({
                      x: x(point.key),
                      y: toMinutes(point.medianActiveMs),
                      hollow: isThin(point.reads),
                    })),
                    endLabel: copy.actual,
                  },
                ]}
                xDomain={[0, Math.max(1, x(keys[keys.length - 1] ?? ""))]}
                xTicks={seriesTicks(keys, strings.months, MOST_TICKS)}
                yTitle={copy.axisPerCase}
                height={HEIGHTS.lines}
                tooltip={(position) => {
                  const point = byX.get(position);
                  return point
                    ? valueText(copy.trendTooltip, {
                        date: shortDate(point.key, strings.months),
                        actual: minutes(point.medianActiveMs),
                        expected:
                          point.medianExpectedMs === null
                            ? strings.missing
                            : minutes(point.medianExpectedMs),
                        reads: point.reads,
                      })
                    : "";
                }}
                ariaLabel={copy.trendTitle}
              />
            );
          }}
        />
      ) : null}
      <div className={styles.pair}>
        <Card
          {...common}
          title={copy.hourTitle}
          note={copy.hourNote}
          view={speed}
          height={`${HEIGHTS.lines}px`}
          isEmpty={(value) => value.byHour.length === 0}
          render={(value) => {
            const [first, last] = dayFrame(
              STATS_CONFIG.dayStartHour,
              STATS_CONFIG.dayEndHour,
              value.byHour.map((hour) => hour.hour * 60),
            );
            const centre = (hour: number) => hour + 0.5;
            const solid = value.byHour.filter((hour) => !isThin(hour.reads));
            return (
              <Lines
                series={[
                  {
                    id: "hour",
                    tone: "data",
                    dots: true,
                    points: value.byHour.map((hour) => ({
                      x: centre(hour.hour),
                      y: toMinutes(hour.medianMs),
                      hollow: isThin(hour.reads),
                    })),
                    band: solid.map((hour) => ({
                      x: centre(hour.hour),
                      low: toMinutes(hour.p25Ms),
                      high: toMinutes(hour.p75Ms),
                    })),
                  },
                ]}
                xDomain={[first, last + 1]}
                xTicks={hourTicks(first, last + 1)}
                yTitle={copy.axisPerCase}
                height={HEIGHTS.lines}
                tooltip={(position) => {
                  const hour = value.byHour.find(
                    (entry) => centre(entry.hour) === position,
                  );
                  return hour
                    ? valueText(copy.hourTooltip, {
                        hour: clockLabel(hour.hour * 60),
                        median: minutes(hour.medianMs),
                        low: minutes(hour.p25Ms),
                        high: minutes(hour.p75Ms),
                        reads: hour.reads,
                      })
                    : "";
                }}
                ariaLabel={copy.hourTitle}
              />
            );
          }}
        />
        <Card
          {...common}
          title={copy.sittingsTitle}
          view={speed}
          height={`${HEIGHTS.ranges}px`}
          isEmpty={(value) => value.sittings.reads === 0}
          render={(value) => {
            const groups = [
              { key: "one", label: copy.one, spread: value.sittings.one },
              {
                key: "interrupted",
                label: copy.interrupted,
                spread: value.sittings.interrupted,
              },
            ];
            const ticks = niceTicks(
              Math.max(...groups.map((group) => toMinutes(group.spread.p75Ms))),
              STATS_CONFIG.chart.valueTicks,
            );
            return (
              <Ranges
                groups={groups.map((group) => ({
                  key: group.key,
                  label: group.label,
                  caption: formatUiString(copy.sittingsCaption, {
                    reads: group.spread.reads,
                  }),
                  low: toMinutes(group.spread.p25Ms),
                  middle: toMinutes(group.spread.medianMs),
                  high: toMinutes(group.spread.p75Ms),
                  middleLabel: isThin(group.spread.reads)
                    ? ""
                    : `${minutes(group.spread.medianMs)} ${strings.units.min}`,
                  tone: group.key === "interrupted" ? "highlight" : "data",
                }))}
                ticks={ticks}
                height={HEIGHTS.ranges}
                describe={(group) => {
                  const spread =
                    group.key === "one"
                      ? value.sittings.one
                      : value.sittings.interrupted;
                  return valueText(copy.sittingsTooltip, {
                    label: group.label,
                    median: minutes(spread.medianMs),
                    low: minutes(spread.p25Ms),
                    high: minutes(spread.p75Ms),
                    reads: spread.reads,
                  });
                }}
                ariaLabel={copy.sittingsTitle}
              />
            );
          }}
        />
      </div>
      {drawnFor("stretch", range) ? (
        <Card
          {...common}
          title={copy.stretchTitle}
          view={speed}
          height={`${HEIGHTS.lines}px`}
          isEmpty={(value) => value.byStretch.length === 0}
          render={(value) => {
            const end = Math.max(
              STATS_CONFIG.minuteTicks.minSpan,
              ...value.byStretch.map(
                (bucket) => bucket.fromMinute + value.bucketMinutes,
              ),
            );
            const centre = (fromMinute: number) =>
              fromMinute + value.bucketMinutes / 2;
            return (
              <Lines
                series={[
                  {
                    id: "stretch",
                    tone: "data",
                    dots: true,
                    points: value.byStretch.map((bucket) => ({
                      x: centre(bucket.fromMinute),
                      y: toMinutes(bucket.medianActiveMs),
                      hollow: isThin(bucket.reads),
                    })),
                  },
                ]}
                xDomain={[0, end]}
                xTicks={minuteTicks(end)}
                yTitle={copy.axisPerCase}
                height={HEIGHTS.lines}
                tooltip={(position) => {
                  const bucket = value.byStretch.find(
                    (entry) => centre(entry.fromMinute) === position,
                  );
                  return bucket
                    ? valueText(copy.stretchTooltip, {
                        from: bucket.fromMinute,
                        to: bucket.fromMinute + value.bucketMinutes,
                        minutes: minutes(bucket.medianActiveMs),
                        reads: bucket.reads,
                      })
                    : "";
                }}
                ariaLabel={copy.stretchTitle}
              />
            );
          }}
        />
      ) : null}
    </>
  );
};
