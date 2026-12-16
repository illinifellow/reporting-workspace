/**
 * Second looks: how often a signed report had to be touched again around Sign (reopened during hold,
 * Sign refused by a check, a laterality remark open at Sign, a version conflict), whether that is
 * growing, which kind dominates, and how it changes with minutes without a break. A rate needs
 * `minRateReads` reads in the period; with fewer every number is a plain count.
 */
import { useStrings } from "@/modules/i18n";
import { Card } from "@/modules/stats/components/card";
import { Lines } from "@/modules/stats/components/lines";
import { RowMarks } from "@/modules/stats/components/rowmarks";
import { Tiles } from "@/modules/stats/components/tiles";
import { STATS_CONFIG } from "@/modules/stats/config";
import { LOADING, useViews, valueText } from "@/modules/stats/sections/views";
import { resolveStatsStrings } from "@/modules/stats/strings";
import {
  dateX,
  drawnFor,
  isThin,
  minuteTicks,
  perHundred,
  rateAllowed,
  seriesTicks,
  shortDate,
} from "@/modules/stats/transforms";

/** Chart heights from config. */
const HEIGHTS = STATS_CONFIG.chart.heights;

/** Most labelled ticks on a date axis. */
const MOST_TICKS = STATS_CONFIG.chart.mostDateTicks;

/**
 * A rate with one decimal.
 *
 * @param value - Per 100.
 * @returns E.g. `6.4`.
 */
const rateText = (value: number) => value.toFixed(1);

/** @returns The Second looks sub-screen. */
export const SecondLooks = () => {
  const strings = useStrings(resolveStatsStrings);
  const copy = strings.secondlooks;
  const { views, range } = useViews("secondlooks");
  const looks = views.secondlooks ?? LOADING;
  const common = { failedText: strings.failed, emptyText: strings.empty };
  const rated = looks.status === "ready" && rateAllowed(looks.value.reads);
  return (
    <>
      {looks.status === "ready" && looks.value.reads > 0 ? (
        <Tiles
          tiles={[
            {
              key: "share",
              label: copy.share,
              value: rated
                ? `${rateText(perHundred(looks.value.flagged, looks.value.reads))} ${copy.perHundred}`
                : String(looks.value.flagged),
              fill: null,
              mark: null,
              caption: valueText(copy.ofCases, {
                reads: looks.value.reads,
              }),
            },
          ]}
        />
      ) : null}
      {drawnFor("rateTrend", range) ? (
        <Card
          {...common}
          title={rated ? copy.trendTitle : copy.countTitle}
          view={looks}
          height={`${HEIGHTS.lines}px`}
          isEmpty={(value) => value.steps.length === 0}
          render={(value) => {
            const keys = value.steps.map((step) => step.key);
            const x = dateX(keys);
            const byX = new Map(value.steps.map((step) => [x(step.key), step]));
            return (
              <Lines
                series={[
                  {
                    id: "share",
                    tone: "data",
                    dots: true,
                    points: value.steps.map((step) => ({
                      x: x(step.key),
                      y: rated
                        ? perHundred(step.flagged, step.reads)
                        : step.flagged,
                      hollow: isThin(step.reads),
                    })),
                  },
                ]}
                xDomain={[0, Math.max(1, x(keys[keys.length - 1] ?? ""))]}
                xTicks={seriesTicks(keys, strings.months, MOST_TICKS)}
                yTitle={rated ? copy.perHundred : strings.units.cases}
                height={HEIGHTS.lines}
                tooltip={(position) => {
                  const step = byX.get(position);
                  if (!step) return "";
                  const words = {
                    date: shortDate(step.key, strings.months),
                    flagged: step.flagged,
                    reads: step.reads,
                    rate: rateText(perHundred(step.flagged, step.reads)),
                  };
                  return valueText(
                    rated ? copy.trendTooltip : copy.countTooltip,
                    words,
                  );
                }}
                ariaLabel={copy.trendTitle}
              />
            );
          }}
        />
      ) : null}
      <Card
        {...common}
        title={copy.kindsTitle}
        note={copy.kindsNote}
        view={looks}
        height={`${HEIGHTS.rows}px`}
        isEmpty={(value) => value.flagged === 0}
        render={(value) => (
          <RowMarks
            mark={"bar"}
            rows={value.kinds.map((kind, index) => ({
              key: kind.kind,
              label: copy.kinds[kind.kind],
              value: kind.count,
              valueLabel: String(kind.count),
              count: "",
              tone: index === 0 ? "highlight" : "data",
            }))}
            xTitle={strings.units.cases}
            describe={(row) =>
              valueText(copy.kindTooltip, {
                kind: row.label,
                count: row.value,
              })
            }
            ariaLabel={copy.kindsTitle}
          />
        )}
      />
      {drawnFor("stretch", range) ? (
        <Card
          {...common}
          title={copy.stretchTitle}
          view={looks}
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
                      y: perHundred(bucket.secondLooks, bucket.reads),
                      hollow: isThin(bucket.reads),
                    })),
                  },
                ]}
                xDomain={[0, end]}
                xTicks={minuteTicks(end)}
                yTitle={copy.stretchAxisValue}
                height={HEIGHTS.lines}
                tooltip={(position) => {
                  const bucket = value.byStretch.find(
                    (entry) => centre(entry.fromMinute) === position,
                  );
                  return bucket
                    ? valueText(copy.stretchTooltip, {
                        from: bucket.fromMinute,
                        to: bucket.fromMinute + value.bucketMinutes,
                        rate: rateText(
                          perHundred(bucket.secondLooks, bucket.reads),
                        ),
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
