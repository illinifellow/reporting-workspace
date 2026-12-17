/**
 * Workload: what the days looked like. One row per day with its work stretches on a shared clock
 * (a week full height, a month compact); over six months the calendar of cases per day takes their
 * place. Below, rest and rhythm (longest stretch, long-stretch days, breaks, late evenings), cases
 * signed by hour of day, then cases and active hours per week.
 */
import { formatUiString, useStrings } from "@/modules/i18n";
import { Calendar } from "@/modules/stats/components/calendar";
import { Card } from "@/modules/stats/components/card";
import { Columns } from "@/modules/stats/components/columns";
import { StepScale } from "@/modules/stats/components/legend";
import { Tiles } from "@/modules/stats/components/tiles";
import { Timeline } from "@/modules/stats/components/timeline";
import { STATS_CONFIG } from "@/modules/stats/config";
import styles from "@/modules/stats/sections/index.module.scss";
import { LOADING, useViews, valueText } from "@/modules/stats/sections/views";
import type { StatsWorkload } from "@/modules/stats/services";
import { resolveStatsStrings } from "@/modules/stats/strings";
import {
  buildCalendar,
  clockLabel,
  dateTicks,
  dayFrame,
  drawnFor,
  formatDuration,
  hourColumns,
  isoWeekday,
  restSummary,
  shortDate,
  STEP_COUNT,
  toMinutes,
  weekStartOf,
} from "@/modules/stats/transforms";

/** Chart heights from config. */
const HEIGHTS = STATS_CONFIG.chart.heights;

/** @returns The Workload sub-screen. */
export const Workload = () => {
  const strings = useStrings(resolveStatsStrings);
  const copy = strings.workload;
  const { views, range } = useViews("workload");
  const workload = views.workload ?? LOADING;
  const common = { failedText: strings.failed, emptyText: strings.empty };
  const weekColumns = (
    value: StatsWorkload,
    pick: (week: StatsWorkload["weeks"][number]) => number,
    tooltip: string,
    title: string,
  ) => {
    const current = weekStartOf(value.range.to);
    const bars = value.weeks.map((week) => ({
      key: week.key,
      value: pick(week),
      highlight: week.key === current,
    }));
    return (
      <Columns
        bars={bars}
        height={HEIGHTS.columns}
        ticksFor={(most) =>
          dateTicks(
            bars.map((bar) => bar.key),
            strings.months,
            most,
          )
        }
        highlightLabel={copy.thisWeek}
        describe={(bar) =>
          formatUiString(tooltip, {
            date: shortDate(bar.key, strings.months),
            value: Math.round(bar.value * 10) / 10,
          })
        }
        ariaLabel={title}
      />
    );
  };
  return (
    <>
      {drawnFor("dayRows", range) ? (
        <Card
          {...common}
          title={copy.daysTitle}
          note={copy.daysNote}
          view={workload}
          height={`${HEIGHTS.timeline}px`}
          isEmpty={(value) => value.days.length === 0}
          render={(value) => {
            const minutes = value.days.flatMap((day) =>
              day.stretches.flatMap((stretch) => [stretch.from, stretch.to]),
            );
            return (
              <Timeline
                rows={value.days.map((day) => ({
                  key: day.date,
                  label: `${strings.weekdays[isoWeekday(day.date) - 1]} ${shortDate(day.date, strings.months)}`,
                  spans: day.stretches.flatMap((stretch, index) => [
                    ...(index
                      ? [
                          {
                            key: `gap:${stretch.from}`,
                            kind: "gap" as const,
                            from: day.stretches[index - 1].to,
                            to: stretch.from,
                            label: "",
                          },
                        ]
                      : []),
                    {
                      key: `${stretch.from}`,
                      kind: "filled" as const,
                      from: stretch.from,
                      to: stretch.to,
                      label: formatDuration(stretch.activeMs),
                    },
                  ]),
                }))}
                compact={value.days.length > STATS_CONFIG.dayRowsCompactAfter}
                frame={dayFrame(
                  STATS_CONFIG.dayStartHour,
                  STATS_CONFIG.dayEndHour,
                  minutes,
                )}
                describe={(span, row) => {
                  if (span.kind === "gap")
                    return valueText(strings.today.breakTooltip, {
                      from: clockLabel(span.from),
                      to: clockLabel(span.to),
                      duration: formatDuration((span.to - span.from) * 60_000),
                    });
                  const day = value.days.find(
                    (entry) => entry.date === row.key,
                  );
                  const stretch = day?.stretches.find(
                    (entry) => `${entry.from}` === span.key,
                  );
                  return stretch
                    ? valueText(copy.dayTooltip, {
                        date: row.label ?? "",
                        from: clockLabel(stretch.from),
                        to: clockLabel(stretch.to),
                        reads: stretch.reads,
                        active: formatDuration(stretch.activeMs),
                      })
                    : "";
                }}
                ariaLabel={copy.daysTitle}
              />
            );
          }}
        />
      ) : null}
      {drawnFor("calendar", range) ? (
        <Card
          {...common}
          title={copy.calendarTitle}
          note={copy.calendarNote}
          view={workload}
          height={`${HEIGHTS.calendar}px`}
          legend={
            <StepScale low={copy.fewer} high={copy.more} steps={STEP_COUNT} />
          }
          render={(value) => {
            const calendar = buildCalendar(
              value.rollups,
              value.range,
              strings.months,
            );
            const cells = new Map(
              calendar.columns
                .flat()
                .flatMap((cell) => (cell ? [[cell.date, cell]] : [])),
            );
            return (
              <Calendar
                columns={calendar.columns.map((column) =>
                  column.map((cell) =>
                    cell
                      ? {
                          key: cell.date,
                          step: cell.step,
                          highlight: cell.today,
                        }
                      : null,
                  ),
                )}
                columnLabels={calendar.months}
                rowLabels={[0, 2, 4].map((row) => ({
                  row,
                  label: strings.weekdays[row],
                }))}
                describe={(datum, row) => {
                  const cell = cells.get(datum.key);
                  return formatUiString(copy.calendarTooltip, {
                    date: `${strings.weekdays[row]} ${shortDate(datum.key, strings.months)}`,
                    cases: cell?.cases ?? 0,
                    active: formatDuration(cell?.activeMs ?? 0),
                  });
                }}
                ariaLabel={copy.calendarTitle}
              />
            );
          }}
        />
      ) : null}
      <Card
        {...common}
        title={copy.restTitle}
        note={formatUiString(copy.restNote, {
          minutes: STATS_CONFIG.longStretchMinutes,
        })}
        view={workload}
        height={`${HEIGHTS.tiles}px`}
        isEmpty={(value) => value.days.length === 0}
        render={(value) => {
          const rest = restSummary(value.days, value.hours);
          return (
            <Tiles
              tiles={[
                {
                  key: "longest",
                  label: copy.longestStretch,
                  value: formatDuration(rest.longestMinutes * 60_000),
                  fill: null,
                  mark: null,
                  caption: copy.longestStretchCaption,
                },
                {
                  key: "longDays",
                  label: copy.longDays,
                  value: String(rest.longDays),
                  fill: rest.days ? rest.longDays / rest.days : 0,
                  mark: null,
                  caption: valueText(copy.longDaysCaption, {
                    days: rest.longDays,
                    total: rest.days,
                  }),
                },
                {
                  key: "breaks",
                  label: copy.breaks,
                  value: String(Math.round(rest.breaks)),
                  fill: null,
                  mark: null,
                  caption: copy.breaksCaption,
                },
                {
                  key: "late",
                  label: copy.late,
                  value: `${Math.round(rest.reads ? (100 * rest.lateReads) / rest.reads : 0)}${strings.units.percent}`,
                  fill: rest.reads ? rest.lateReads / rest.reads : 0,
                  mark: null,
                  caption: valueText(copy.lateCaption, {
                    cases: rest.lateReads,
                    hour: STATS_CONFIG.lateHour,
                  }),
                },
              ]}
            />
          );
        }}
      />
      <Card
        {...common}
        title={copy.hoursTitle}
        note={copy.hoursNote}
        view={workload}
        height={`${HEIGHTS.columns}px`}
        isEmpty={(value) => value.hours.every((count) => count === 0)}
        render={(value) => {
          const bars = hourColumns(value.hours);
          return (
            <Columns
              bars={bars}
              height={HEIGHTS.columns}
              integer
              ticksFor={() =>
                bars.flatMap((bar, index) =>
                  Number(bar.key) % STATS_CONFIG.hourTickEvery
                    ? []
                    : [{ index, label: clockLabel(Number(bar.key) * 60) }],
                )
              }
              describe={(bar) =>
                formatUiString(copy.hoursTooltip, {
                  hour: bar.key,
                  next: Number(bar.key) + 1,
                  value: bar.value,
                })
              }
              ariaLabel={copy.hoursTitle}
            />
          );
        }}
      />
      <div className={styles.pair}>
        <Card
          {...common}
          title={copy.weeklyCasesTitle}
          view={workload}
          height={`${HEIGHTS.columns}px`}
          isEmpty={(value) => value.weeks.length === 0}
          render={(value) =>
            weekColumns(
              value,
              (week) => week.reads,
              copy.weeklyCasesTooltip,
              copy.weeklyCasesTitle,
            )
          }
        />
        <Card
          {...common}
          title={copy.weeklyHoursTitle}
          view={workload}
          height={`${HEIGHTS.columns}px`}
          isEmpty={(value) => value.weeks.length === 0}
          render={(value) =>
            weekColumns(
              value,
              (week) => toMinutes(week.activeMs) / 60,
              copy.weeklyHoursTooltip,
              copy.weeklyHoursTitle,
            )
          }
        />
      </div>
    </>
  );
};
