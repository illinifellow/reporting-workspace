/**
 * Today: is the reader on the usual pace at this hour? Four tiles compare today with the usual value
 * by this time of day, the pace line climbs over the band of the usual day, and the day's work
 * stretches and breaks sit on a clock below.
 */
import { useStrings } from "@/modules/i18n";
import { Card } from "@/modules/stats/components/card";
import { Lines } from "@/modules/stats/components/lines";
import { Tiles, type TileDatum } from "@/modules/stats/components/tiles";
import { Timeline } from "@/modules/stats/components/timeline";
import { STATS_CONFIG } from "@/modules/stats/config";
import { LOADING, useViews, valueText } from "@/modules/stats/sections/views";
import type { StatsPace } from "@/modules/stats/services";
import {
  resolveStatsStrings,
  type StatsStrings,
} from "@/modules/stats/strings";
import {
  clockLabel,
  compare,
  dayFrame,
  daySegments,
  formatDuration,
  formatMinutes,
  hourTicks,
  paceBand,
  paceSteps,
} from "@/modules/stats/transforms";

/** Chart heights from config. */
const HEIGHTS = STATS_CONFIG.chart.heights;

/**
 * The four tiles: cases, active time and minutes per case against the usual value by this time of
 * day, and the stretch in progress.
 *
 * @param pace - `GET /api/stats/pace`.
 * @param strings - Stats copy.
 * @returns Tile data.
 */
const paceTiles = (pace: StatsPace, strings: StatsStrings): TileDatum[] => {
  const copy = strings.today;
  const { figures } = pace;
  const hasBaseline = pace.baselineDays > 0;
  const minutes = (ms: number) => `${formatMinutes(ms)} ${strings.units.min}`;
  const against = (
    key: string,
    label: string,
    value: number,
    usual: number,
    format: (value: number) => string,
    usualWords: string,
    words: Record<string, string> = {},
  ): TileDatum => {
    const comparison = compare(value, usual);
    return {
      key,
      label,
      value: format(value),
      fill: comparison.fill,
      mark: hasBaseline ? comparison.mark : null,
      caption: hasBaseline
        ? valueText(usualWords, { ...words, value: format(usual) })
        : copy.noBaseline,
    };
  };
  const by = { time: clockLabel(pace.nowMinute) };
  return [
    against(
      "cases",
      copy.cases,
      figures.cases,
      figures.usualCases,
      (value) => String(Math.round(value)),
      copy.usualBy,
      by,
    ),
    against(
      "active",
      copy.active,
      figures.activeMs,
      figures.usualActiveMs,
      formatDuration,
      copy.usualBy,
      by,
    ),
    against(
      "median",
      copy.median,
      figures.medianActiveMs,
      figures.usualMedianActiveMs,
      minutes,
      copy.usual,
    ),
    {
      key: "stretch",
      label: copy.stretch,
      value: figures.stretchMs
        ? formatDuration(figures.stretchMs)
        : copy.onBreak,
      fill: null,
      mark: null,
      caption: "",
    },
  ];
};

/** A day with nothing yet, the sample the tiles are sketched from while the pace loads. */
const SKETCH_PACE: StatsPace = {
  range: { from: "", to: "", timeZone: "" },
  nowMinute: 0,
  frame: [0, 0],
  baselineDays: 0,
  usual: [],
  today: [],
  figures: {
    cases: 0,
    usualCases: 0,
    activeMs: 0,
    usualActiveMs: 0,
    medianActiveMs: 0,
    usualMedianActiveMs: 0,
    stretchMs: 0,
  },
};

/** @returns The Today sub-screen. */
export const Today = () => {
  const strings = useStrings(resolveStatsStrings);
  const copy = strings.today;
  const { views } = useViews("today");
  const pace = views.pace ?? LOADING;
  const bouts = views.bouts ?? LOADING;
  const nowMinute = pace.status === "ready" ? pace.value.nowMinute : null;
  return (
    <>
      {pace.status === "ready" ? (
        <Tiles tiles={paceTiles(pace.value, strings)} />
      ) : (
        <Tiles sketch tiles={paceTiles(SKETCH_PACE, strings)} />
      )}
      <Card
        failedText={strings.failed}
        emptyText={strings.empty}
        title={copy.paceTitle}
        note={
          pace.status === "ready"
            ? valueText(copy.paceNote, { days: pace.value.baselineDays })
            : undefined
        }
        view={pace}
        height={`${HEIGHTS.pace}px`}
        isEmpty={(value) => value.usual.length === 0}
        render={(value) => {
          const { band, median } = paceBand(value);
          const steps = paceSteps(value);
          const first = value.frame[0] / 60;
          const last = value.frame[1] / 60;
          const at = (minute: number, points: { x: number; y: number }[]) =>
            [...points].reverse().find((point) => point.x <= minute)?.y ?? 0;
          return (
            <Lines
              series={[
                {
                  id: "usual",
                  tone: "data",
                  points: median,
                  band,
                  endLabel: copy.usualLabel,
                  dots: false,
                },
                {
                  id: "today",
                  tone: "highlight",
                  points: steps,
                  endLabel: copy.todayLabel,
                  dots: false,
                },
              ]}
              xDomain={[value.frame[0], value.frame[1]]}
              xTicks={hourTicks(first, last).map((tick) => ({
                value: tick.value * 60,
                label: tick.label,
              }))}
              yTitle={copy.paceAxis}
              height={HEIGHTS.pace}
              tooltip={(minute) => {
                const usual = value.usual
                  .filter((step) => step.minute <= minute)
                  .at(-1);
                return valueText(copy.paceTooltip, {
                  time: clockLabel(minute),
                  today:
                    minute <= value.nowMinute
                      ? at(minute, steps)
                      : strings.missing,
                  usual: usual ? Math.round(usual.median) : strings.missing,
                  low: usual ? Math.round(usual.p25) : strings.missing,
                  high: usual ? Math.round(usual.p75) : strings.missing,
                });
              }}
              ariaLabel={copy.paceTitle}
            />
          );
        }}
      />
      <Card
        failedText={strings.failed}
        emptyText={copy.noBouts}
        title={copy.boutsTitle}
        view={bouts}
        height={`${HEIGHTS.timeline}px`}
        isEmpty={(value) => value.bouts.length === 0}
        render={(value) => {
          const segments = daySegments(
            value.bouts,
            value.breaks,
            value.timeZone,
          );
          const lastBout = segments
            .filter((segment) => segment.kind === "bout")
            .at(-1);
          const working =
            pace.status === "ready" && pace.value.figures.stretchMs > 0;
          const row = {
            key: value.date,
            spans: segments.map((segment) => ({
              key: `${segment.kind}:${segment.from}`,
              kind:
                segment.kind === "break"
                  ? ("gap" as const)
                  : working && segment === lastBout
                    ? ("current" as const)
                    : ("filled" as const),
              from: segment.from,
              to: segment.to,
              label:
                segment.kind === "bout"
                  ? formatDuration(segment.durationMs)
                  : copy.break,
            })),
          };
          const byKey = new Map(
            segments.map((segment) => [
              `${segment.kind}:${segment.from}`,
              segment,
            ]),
          );
          return (
            <Timeline
              rows={[row]}
              frame={dayFrame(
                STATS_CONFIG.dayStartHour,
                STATS_CONFIG.dayEndHour,
                [
                  ...(nowMinute === null ? [] : [nowMinute]),
                  ...segments.flatMap((segment) => [segment.from, segment.to]),
                ],
              )}
              marker={
                nowMinute === null
                  ? undefined
                  : {
                      at: nowMinute,
                      label: `${copy.now} ${clockLabel(nowMinute)}`,
                    }
              }
              describe={(span) => {
                const segment = byKey.get(span.key);
                if (!segment) return "";
                const times = {
                  from: clockLabel(segment.from),
                  to: clockLabel(segment.to),
                };
                return segment.kind === "bout"
                  ? valueText(copy.boutTooltip, {
                      ...times,
                      active: formatDuration(segment.durationMs),
                      reads: segment.reads,
                    })
                  : valueText(copy.breakTooltip, {
                      ...times,
                      duration: formatDuration(segment.durationMs),
                    });
              }}
              ariaLabel={copy.boutsTitle}
            />
          );
        }}
      />
    </>
  );
};
