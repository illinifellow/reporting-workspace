/**
 * Overview: today against the 30-day median (four tiles), cases per day as a calendar, time per
 * case by weekday and hour, and cases per working day with the median line.
 */
import { Skeleton } from "@/components/skeleton";
import { formatUiString, useStrings } from "@/modules/i18n";
import { Calendar } from "@/modules/stats/components/calendar";
import { Card } from "@/modules/stats/components/card";
import { Columns } from "@/modules/stats/components/columns";
import { Heatmap } from "@/modules/stats/components/heatmap";
import { StepScale } from "@/modules/stats/components/legend";
import {
  Tiles,
  tileNumberClass,
  type TileDatum,
} from "@/modules/stats/components/tiles";
import { STATS_CONFIG } from "@/modules/stats/config";
import styles from "@/modules/stats/sections/index.module.scss";
import { LOADING, useViews } from "@/modules/stats/sections/views";
import type { StatsSummary } from "@/modules/stats/services";
import {
  resolveStatsStrings,
  type StatsStrings,
} from "@/modules/stats/strings";
import {
  buildCalendar,
  buildHeatmap,
  compare,
  dateTicks,
  formatDuration,
  formatMinutes,
  shortDate,
  STEP_COUNT,
  workingDayBars,
} from "@/modules/stats/transforms";

/** Chart heights from config. */
const HEIGHTS = STATS_CONFIG.chart.heights;

/**
 * The four headline tiles: today, a meter against the 30-day median, the median and the
 * difference in words (no median before the first worked day).
 *
 * @param summary - `GET /api/stats/summary`.
 * @param strings - Stats copy.
 * @returns Tile data.
 */
const headlineTiles = (
  summary: StatsSummary,
  strings: StatsStrings,
): TileDatum[] => {
  const { today, baseline } = summary;
  const copy = strings.tiles;
  const hasBaseline = baseline.casesSigned > 0;
  const minutes = (ms: number) => `${formatMinutes(ms)} ${strings.units.min}`;
  const count = (n: number) => String(Math.round(n));
  return [
    {
      key: "cases",
      label: copy.cases,
      value: today.casesSigned,
      base: baseline.casesSigned,
      format: count,
    },
    {
      key: "active",
      label: copy.activeTime,
      value: today.activeMs,
      base: baseline.activeMs,
      format: formatDuration,
    },
    {
      key: "longest",
      label: copy.longestStretch,
      value: today.longestBoutMs,
      base: baseline.longestBoutMs,
      format: formatDuration,
    },
    {
      key: "median",
      label: copy.medianPerCase,
      value: today.medianActiveMs,
      base: baseline.medianActiveMs,
      format: minutes,
    },
  ].map((tile) => {
    const comparison = compare(tile.value, tile.base);
    const difference =
      comparison.delta === 0
        ? copy.same
        : `${tile.format(Math.abs(comparison.delta))} ${comparison.delta > 0 ? copy.above : copy.below}`;
    return {
      key: tile.key,
      label: tile.label,
      value: tile.format(tile.value),
      fill: comparison.fill,
      mark: hasBaseline ? comparison.mark : null,
      caption: hasBaseline ? (
        <>
          {copy.baseline}{" "}
          <span className={tileNumberClass}>{tile.format(tile.base)}</span>
          {" · "}
          <span className={tileNumberClass}>{difference}</span>
        </>
      ) : (
        copy.noBaseline
      ),
    };
  });
};

/** @returns The overview. */
export const Overview = () => {
  const strings = useStrings(resolveStatsStrings);
  const { views, range } = useViews("overview");
  const summary = views.summary ?? LOADING;
  const daily = views.daily ?? LOADING;
  const heatmap = views.heatmap ?? LOADING;
  const rangeWords = strings.rangeWords[range];
  const common = { failedText: strings.failed, emptyText: strings.empty };
  const twoDigits = (hour: number) => String(hour).padStart(2, "0");
  return (
    <>
      <h3 className={styles.heading}>{strings.tiles.heading}</h3>
      {summary.status === "ready" ? (
        <Tiles tiles={headlineTiles(summary.value, strings)} />
      ) : (
        <div className={styles.tileRow}>
          {[0, 1, 2, 3].map((index) => (
            <Skeleton
              key={index}
              shape={"plate"}
              width={"100%"}
              height={`${HEIGHTS.tiles}px`}
            />
          ))}
        </div>
      )}
      <div className={styles.pair}>
        <Card
          {...common}
          title={strings.calendar.title}
          note={formatUiString(strings.calendar.note, { range: rangeWords })}
          view={daily}
          height={`${HEIGHTS.calendar}px`}
          legend={
            <StepScale
              low={strings.calendar.fewer}
              high={strings.calendar.more}
              steps={STEP_COUNT}
            />
          }
          render={(value) => {
            const calendar = buildCalendar(
              value.days,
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
                  return formatUiString(strings.calendar.tooltip, {
                    date: `${strings.weekdays[row]} ${shortDate(datum.key, strings.months)}`,
                    cases: cell?.cases ?? 0,
                    active: formatDuration(cell?.activeMs ?? 0),
                  });
                }}
                ariaLabel={strings.calendar.title}
              />
            );
          }}
        />
        <Card
          {...common}
          title={strings.heatmap.title}
          view={heatmap}
          height={`${HEIGHTS.heatmap}px`}
          isEmpty={(value) => value.cells.length === 0}
          legend={
            <StepScale
              low={strings.heatmap.faster}
              high={formatUiString(strings.heatmap.slower, {
                range: rangeWords,
              })}
              steps={STEP_COUNT}
              withEmpty={false}
            />
          }
          render={(value) => {
            const map = buildHeatmap(value.cells);
            return (
              <Heatmap
                rows={map.weekdays.map((weekday) => ({
                  key: String(weekday),
                  label: strings.weekdays[weekday - 1],
                }))}
                columns={map.hours.map((hour) => ({
                  key: String(hour),
                  label: twoDigits(hour),
                }))}
                stepOf={(row, column) =>
                  map.cells.get(`${row}:${column}`)?.step ?? 0
                }
                describe={(row, column) => {
                  const cell = map.cells.get(`${row}:${column}`);
                  return formatUiString(strings.heatmap.tooltip, {
                    weekday: strings.weekdays[Number(row) - 1],
                    hour: `${twoDigits(Number(column))}:00`,
                    minutes: formatMinutes(cell?.medianActiveMs ?? 0),
                    reads: cell?.reads ?? 0,
                  });
                }}
                ariaLabel={strings.heatmap.title}
              />
            );
          }}
        />
      </div>
      <Card
        {...common}
        title={strings.workingDays.title}
        note={formatUiString(strings.workingDays.note, {
          count: STATS_CONFIG.workingDays,
        })}
        view={daily}
        height={`${HEIGHTS.columns}px`}
        isEmpty={(value) => value.days.every((day) => day.casesSigned === 0)}
        render={(value) => {
          const { bars, median } = workingDayBars(
            value.days,
            value.range.to,
            STATS_CONFIG.workingDays,
          );
          return (
            <Columns
              bars={bars}
              height={HEIGHTS.columns}
              integer
              ticksFor={(most) =>
                dateTicks(
                  bars.map((bar) => bar.key),
                  strings.months,
                  most,
                )
              }
              reference={{
                value: median,
                label: formatUiString(strings.workingDays.median, {
                  value: Math.round(median),
                }),
              }}
              highlightLabel={strings.workingDays.today}
              describe={(bar) =>
                formatUiString(strings.workingDays.tooltip, {
                  date: shortDate(bar.key, strings.months),
                  cases: bar.value,
                })
              }
              ariaLabel={strings.workingDays.title}
            />
          );
        }}
      />
    </>
  );
};
