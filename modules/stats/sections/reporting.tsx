/**
 * Reporting: how much of the prefilled draft survives to the signature (per day or week and per
 * region), AI review suggestions applied, which case features add minutes against the reader's
 * typical case, the slowest reads of the period (each opens its case while the case still exists),
 * and how often a prior is opened when there is one.
 */
import { useStrings, formatUiString } from "@/modules/i18n";
import { Card } from "@/modules/stats/components/card";
import { Lines } from "@/modules/stats/components/lines";
import { RowMarks } from "@/modules/stats/components/rowmarks";
import { Tiles } from "@/modules/stats/components/tiles";
import { Trend } from "@/modules/stats/components/trend";
import { STATS_CONFIG } from "@/modules/stats/config";
import styles from "@/modules/stats/sections/index.module.scss";
import { LOADING, useViews, valueText } from "@/modules/stats/sections/views";
import type { StatsReporting } from "@/modules/stats/services";
import { resolveStatsStrings } from "@/modules/stats/strings";
import {
  dateTicks,
  dateX,
  drawnFor,
  formatMinutes,
  isThin,
  perHundred,
  percent,
  seriesTicks,
  shortDate,
  toMinutes,
} from "@/modules/stats/transforms";
import { worklistActions } from "@/modules/worklist/reducer";
import { workstationActions } from "@/modules/workstation/reducer";
import { useAppDispatch } from "@/store/hooks";

/** Chart heights from config. */
const HEIGHTS = STATS_CONFIG.chart.heights;

/** Most labelled ticks on a date axis. */
const MOST_TICKS = STATS_CONFIG.chart.mostDateTicks;

/** @returns The Reporting sub-screen. */
export const Reporting = () => {
  const strings = useStrings(resolveStatsStrings);
  const copy = strings.reporting;
  const dispatch = useAppDispatch();
  const { views, range } = useViews("reporting");
  const reporting = views.reporting ?? LOADING;
  const common = { failedText: strings.failed, emptyText: strings.empty };
  const signed = (ms: number) =>
    `${ms >= 0 ? "+" : "−"}${formatMinutes(Math.abs(ms))}`;
  const factorLabel = (row: StatsReporting["factors"][number]) =>
    formatUiString(copy.factors[row.factor] ?? row.factor, {
      level: row.level,
    });
  const openCase = (caseId: string) => {
    dispatch(workstationActions.OPEN_SCREEN("workspace"));
    dispatch(worklistActions.OPEN_CASE(caseId));
  };
  return (
    <>
      {reporting.status === "ready" && reporting.value.reads > 0 ? (
        <Tiles
          tiles={[
            {
              key: "draft",
              label: copy.draftShare,
              value: `${percent(reporting.value.draft.kept, reporting.value.draft.prefilled)} ${strings.units.percent}`,
              fill: null,
              mark: null,
              caption: copy.draftCaption,
            },
            {
              key: "suggestions",
              label: copy.suggestions,
              value: perHundred(
                reporting.value.draft.suggestionsAccepted,
                reporting.value.reads,
              ).toFixed(1),
              fill: null,
              mark: null,
              caption: copy.suggestionsCaption,
            },
            {
              key: "priors",
              label: copy.priorsShare,
              value: `${percent(reporting.value.priors.opened, reporting.value.priors.withPriors)} ${strings.units.percent}`,
              fill: null,
              mark: null,
              caption: valueText(copy.priorsCount, {
                opened: reporting.value.priors.opened,
                count: reporting.value.priors.withPriors,
              }),
            },
          ]}
        />
      ) : null}
      <div className={styles.pair}>
        {drawnFor("trend", range) ? (
          <Card
            {...common}
            title={copy.draftTitle}
            view={reporting}
            height={`${HEIGHTS.lines}px`}
            isEmpty={(value) => value.draft.steps.length === 0}
            render={(value) => {
              const keys = value.draft.steps.map((step) => step.key);
              const x = dateX(keys);
              const byX = new Map(
                value.draft.steps.map((step) => [x(step.key), step]),
              );
              return (
                <Lines
                  series={[
                    {
                      id: "kept",
                      tone: "highlight",
                      points: value.draft.steps.map((step) => ({
                        x: x(step.key),
                        y: percent(step.kept, step.prefilled),
                        hollow: isThin(step.reads),
                      })),
                    },
                  ]}
                  xDomain={[0, Math.max(1, x(keys[keys.length - 1] ?? ""))]}
                  xTicks={seriesTicks(keys, strings.months, MOST_TICKS)}
                  yTitle={copy.draftAxis}
                  height={HEIGHTS.lines}
                  tooltip={(position) => {
                    const step = byX.get(position);
                    return step
                      ? valueText(copy.draftTooltip, {
                          date: shortDate(step.key, strings.months),
                          share: percent(step.kept, step.prefilled),
                          reads: step.reads,
                        })
                      : "";
                  }}
                  ariaLabel={copy.draftTitle}
                />
              );
            }}
          />
        ) : null}
        <Card
          {...common}
          title={copy.regionsTitle}
          view={reporting}
          height={`${HEIGHTS.rows}px`}
          isEmpty={(value) => value.draft.regions.length === 0}
          render={(value) => (
            <RowMarks
              mark={"bar"}
              rows={value.draft.regions.map((region) => ({
                key: region.region,
                label: copy.regions[region.region] ?? region.region,
                value: percent(region.kept, region.prefilled),
                valueLabel: `${percent(region.kept, region.prefilled)} ${strings.units.percent}`,
                count: formatUiString(copy.casesCount, { reads: region.reads }),
                hollow: isThin(region.reads),
              }))}
              xTitle={copy.draftAxis}
              describe={(row) =>
                // `count` and `valueLabel` carry their units ("129 cases", "+1.7 min").
                valueText(copy.regionTooltip, {
                  region: row.label,
                  share: row.value,
                  reads: row.count,
                })
              }
              ariaLabel={copy.regionsTitle}
            />
          )}
        />
      </div>
      <Card
        {...common}
        title={copy.factorsTitle}
        note={copy.factorsNote}
        view={reporting}
        height={`${HEIGHTS.rows}px`}
        isEmpty={(value) => value.factors.length === 0}
        render={(value) => (
          <RowMarks
            mark={"dot"}
            rows={value.factors.map((row) => ({
              key: `${row.factor}:${row.level}`,
              label: factorLabel(row),
              value: toMinutes(row.deltaMs),
              valueLabel: `${signed(row.deltaMs)} ${strings.units.min}`,
              count: formatUiString(copy.casesCount, { reads: row.reads }),
              hollow: isThin(row.reads),
            }))}
            xTitle={copy.factorsAxis}
            describe={(row) =>
              valueText(copy.factorTooltip, {
                label: row.label,
                delta: row.valueLabel,
                reads: row.count,
              })
            }
            ariaLabel={copy.factorsTitle}
          />
        )}
      />
      <div className={styles.pair}>
        <Card
          {...common}
          title={copy.slowestTitle}
          view={reporting}
          height={`${HEIGHTS.rows}px`}
          isEmpty={(value) => value.slowest.length === 0}
          render={(value) => (
            <ol className={styles.list}>
              {value.slowest.map((read, index) => {
                const words = valueText(copy.slowestRow, {
                  date: shortDate(read.date, strings.months),
                  region: copy.regions[read.region] ?? read.region,
                  priors: read.priors,
                  sittings: read.sittings,
                });
                const minutes = formatUiString(copy.slowestMinutes, {
                  minutes: formatMinutes(read.activeMs),
                });
                const caseId = read.caseId;
                return (
                  <li key={`${read.date}:${index}`} className={styles.listRow}>
                    {caseId ? (
                      <button
                        type={"button"}
                        className={styles.listLink}
                        data-hint={copy.openCase}
                        onClick={() => openCase(caseId)}
                      >
                        {words}
                      </button>
                    ) : (
                      <span>{words}</span>
                    )}
                    <span className={styles.listValue}>{minutes}</span>
                  </li>
                );
              })}
            </ol>
          )}
        />
        {drawnFor("trend", range) ? (
          <Card
            {...common}
            title={copy.priorsTitle}
            view={reporting}
            height={`${HEIGHTS.trend}px`}
            isEmpty={(value) => value.priors.steps.length === 0}
            render={(value) => {
              const points = value.priors.steps.map((step) => ({
                date: step.key,
                value: percent(step.opened, step.withPriors),
              }));
              return (
                <Trend
                  points={points}
                  height={HEIGHTS.trend}
                  format={(share) => `${share} ${strings.units.percent}`}
                  extremes={(max, min) => `${min}–${max}`}
                  latestLabel={""}
                  ticksFor={(most) =>
                    dateTicks(
                      points.map((point) => point.date),
                      strings.months,
                      most,
                    )
                  }
                  describe={(point) => {
                    const step = value.priors.steps.find(
                      (entry) => entry.key === point.date,
                    );
                    return valueText(copy.priorsTooltip, {
                      date: shortDate(point.date, strings.months),
                      share: point.value,
                      opened: step?.opened ?? 0,
                      count: step?.withPriors ?? 0,
                    });
                  }}
                  ariaLabel={copy.priorsTitle}
                />
              );
            }}
          />
        ) : null}
      </div>
    </>
  );
};
