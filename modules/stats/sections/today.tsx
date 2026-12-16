/**
 * Today: the day's stretches of work and breaks on a clock, the day's speed by hour against the
 * typical day (median with a band up to the 90th percentile), and the day's numbers beside them.
 */
import { Skeleton } from "@/components/skeleton";
import { formatUiString, useStrings } from "@/modules/i18n";
import { Card } from "@/modules/stats/components/card";
import { Lines } from "@/modules/stats/components/lines";
import { Timeline } from "@/modules/stats/components/timeline";
import { STATS_CONFIG } from "@/modules/stats/config";
import styles from "@/modules/stats/sections/index.module.scss";
import { LOADING, useViews } from "@/modules/stats/sections/views";
import type { StatsView } from "@/modules/stats/selectors";
import type { StatsSpeed } from "@/modules/stats/services";
import { resolveStatsStrings } from "@/modules/stats/strings";
import {
  clockLabel,
  dayFrame,
  daySegments,
  formatDuration,
  formatMinutes,
  hourTicks,
  speedPoints,
} from "@/modules/stats/transforms";

/** Chart heights from config. */
const HEIGHTS = STATS_CONFIG.chart.heights;

/**
 * Minutes since local midnight now.
 *
 * @returns Minutes.
 */
const nowMinutes = () => {
  const now = new Date();
  return now.getHours() * 60 + now.getMinutes();
};

/** @returns The Today sub-screen. */
export const Today = () => {
  const strings = useStrings(resolveStatsStrings);
  const copy = strings.today;
  const { views } = useViews("today");
  const summary = views.summary ?? LOADING;
  const bouts = views.bouts ?? LOADING;
  const speed = views.speed ?? LOADING;
  const typical = views.typicalSpeed ?? LOADING;
  const common = { failedText: strings.failed, emptyText: copy.noBouts };
  const now = nowMinutes();
  const speedView: StatsView<{ today: StatsSpeed; typical: StatsSpeed }> =
    speed.status === "ready" && typical.status === "ready"
      ? {
          status: "ready" as const,
          value: { today: speed.value, typical: typical.value },
        }
      : speed.status === "failed" || typical.status === "failed"
        ? { status: "failed" as const }
        : LOADING;
  const facts =
    summary.status === "ready" && bouts.status === "ready"
      ? [
          { label: copy.stretches, value: String(bouts.value.bouts.length) },
          {
            label: copy.longest,
            value: formatDuration(summary.value.today.longestBoutMs),
          },
          {
            label: copy.breaks,
            value: formatUiString(copy.breaksValue, {
              count: bouts.value.breaks.length,
              duration: formatDuration(
                bouts.value.breaks.reduce(
                  (sum, pause) => sum + pause.durationMs,
                  0,
                ),
              ),
            }),
          },
          {
            label: copy.signed,
            value: String(summary.value.today.casesSigned),
          },
          {
            label: copy.active,
            value: formatDuration(summary.value.today.activeMs),
          },
          {
            label: copy.median,
            value: `${formatMinutes(summary.value.today.medianActiveMs)} ${strings.units.min}`,
          },
        ]
      : null;
  return (
    <div className={styles.todayGrid}>
      <div className={styles.column}>
        <Card
          {...common}
          title={copy.boutsTitle}
          note={copy.boutsNote}
          view={bouts}
          height={`${HEIGHTS.timeline}px`}
          isEmpty={(value) => value.bouts.length === 0}
          render={(value) => {
            const segments = daySegments(
              value.bouts,
              value.breaks,
              value.timeZone,
            );
            const byKey = new Map(
              segments.map((segment) => [
                `${segment.kind}:${segment.from}`,
                segment,
              ]),
            );
            return (
              <Timeline
                spans={segments.map((segment) => ({
                  key: `${segment.kind}:${segment.from}`,
                  kind: segment.kind === "bout" ? "filled" : "gap",
                  from: segment.from,
                  to: segment.to,
                  label:
                    segment.kind === "bout"
                      ? formatDuration(segment.durationMs)
                      : copy.break,
                }))}
                frame={dayFrame(
                  STATS_CONFIG.dayStartHour,
                  STATS_CONFIG.dayEndHour,
                  [
                    now,
                    ...segments.flatMap((segment) => [
                      segment.from,
                      segment.to,
                    ]),
                  ],
                )}
                marker={{ at: now, label: `${copy.now} ${clockLabel(now)}` }}
                describe={(span) => {
                  const segment = byKey.get(span.key);
                  if (!segment) return "";
                  const times = {
                    from: clockLabel(segment.from),
                    to: clockLabel(segment.to),
                  };
                  return segment.kind === "bout"
                    ? formatUiString(copy.boutTooltip, {
                        ...times,
                        active: formatDuration(segment.durationMs),
                        reads: segment.reads,
                      })
                    : formatUiString(copy.breakTooltip, {
                        ...times,
                        duration: formatDuration(segment.durationMs),
                      });
                }}
                ariaLabel={copy.boutsTitle}
              />
            );
          }}
        />
        <Card
          failedText={strings.failed}
          emptyText={strings.empty}
          title={copy.speedTitle}
          note={copy.speedNote}
          view={speedView}
          height={`${HEIGHTS.speed}px`}
          isEmpty={(value) =>
            value.today.byHour.length === 0 && value.typical.byHour.length === 0
          }
          render={(value) => {
            const todayPoints = speedPoints(value.today.byHour);
            const typicalPoints = speedPoints(value.typical.byHour);
            const [first, last] = dayFrame(
              STATS_CONFIG.dayStartHour,
              STATS_CONFIG.dayEndHour,
              [...todayPoints, ...typicalPoints].map(
                (point) => point.hour * 60,
              ),
            );
            const centre = (hour: number) => hour + 0.5;
            return (
              <Lines
                series={[
                  {
                    id: "typical",
                    tone: "data",
                    points: typicalPoints.map((point) => ({
                      x: centre(point.hour),
                      y: point.minutes,
                    })),
                    band: typicalPoints.map((point) => ({
                      x: centre(point.hour),
                      low: point.minutes,
                      high: point.p90Minutes,
                    })),
                    endLabel: copy.typical,
                  },
                  {
                    id: "today",
                    tone: "highlight",
                    points: todayPoints.map((point) => ({
                      x: centre(point.hour),
                      y: point.minutes,
                    })),
                    endLabel: copy.todaySeries,
                  },
                ]}
                xDomain={[first, last + 1]}
                xTicks={hourTicks(first, last + 1)}
                yTitle={strings.fatigue.axisPerCase}
                height={HEIGHTS.speed}
                tooltip={(x) => {
                  const hour = Math.floor(x);
                  const find = (points: typeof todayPoints) =>
                    points.find((point) => point.hour === hour);
                  return formatUiString(copy.tooltip, {
                    hour: clockLabel(hour * 60),
                    today: find(todayPoints)?.minutes.toFixed(1) ?? "–",
                    typical: find(typicalPoints)?.minutes.toFixed(1) ?? "–",
                  });
                }}
                ariaLabel={copy.speedTitle}
              />
            );
          }}
        />
      </div>
      <aside className={styles.facts}>
        {facts
          ? facts.map((fact) => (
              <div key={fact.label} className={styles.fact}>
                <span className={styles.factLabel}>{fact.label}</span>
                <span className={styles.factValue}>{fact.value}</span>
              </div>
            ))
          : [0, 1, 2, 3, 4, 5].map((index) => (
              <Skeleton key={index} shape={"bar"} width={"70%"} />
            ))}
      </aside>
    </div>
  );
};
