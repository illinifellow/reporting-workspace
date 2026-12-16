/**
 * One horizontal row per item against a shared zero: a bar (amounts) or a dot on a faint stem (a
 * difference that can be negative). The item's name on the left, its count on the right, its value
 * printed past the mark unless the row is thin (drawn hollow, no value). Value ticks below with faint
 * vertical grid lines and an axis title. Rows arrive in the order to draw them; data, labels and
 * tooltip text come through props.
 */
import type { ReactNode } from "react";
import {
  AxisTitles,
  CHART,
  chartStyles,
  linear,
  TimeTicks,
  useTooltip,
  useWidth,
} from "@/modules/stats/components/chart";
import { niceTicks, tickLabel } from "@/modules/stats/transforms";

/** One row. */
export interface RowMark {
  key: string;
  label: string;
  value: number;
  /** The value as printed past the mark. */
  valueLabel: string;
  /** Text in the right column (the number of cases). */
  count: string;
  /** A thin row: drawn hollow, no value printed. */
  hollow?: boolean;
  tone?: "data" | "highlight";
}

/** Props of {@link RowMarks}. */
interface RowMarksProps {
  rows: RowMark[];
  /** Bars from zero, or dots on a stem from zero. */
  mark: "bar" | "dot";
  /** Title of the value axis. */
  xTitle: string;
  /** Tooltip text of a row. */
  describe: (row: RowMark) => ReactNode;
  ariaLabel: string;
}

/**
 * Value ticks covering every value, zero included, on both sides when a value is negative.
 *
 * @param values - Row values.
 * @returns Ascending ticks.
 */
const valueTicks = (values: number[]): number[] => {
  const high = niceTicks(Math.max(0, ...values), CHART.valueTicks);
  const lowest = Math.min(0, ...values);
  if (lowest >= 0) return high;
  const step = high[1] - high[0];
  const below = Array.from(
    { length: Math.ceil(-lowest / step) },
    (_, index) => -(index + 1) * step,
  ).reverse();
  return [...below, ...high];
};

/**
 * @param props - {@link RowMarksProps}.
 * @returns The chart.
 */
export const RowMarks = ({
  rows,
  mark,
  xTitle,
  describe,
  ariaLabel,
}: RowMarksProps) => {
  const { ref, width } = useWidth<HTMLDivElement>();
  const tooltip = useTooltip();
  const geometry = CHART.rows;
  const offset = CHART.labelOffset;
  const lowest = Math.min(0, ...rows.map((row) => row.value));
  const left = geometry.label + (lowest < 0 ? geometry.value : 0);
  const right = width - geometry.count - geometry.value;
  const top = CHART.margin.top;
  const bottom = top + rows.length * geometry.row;
  const height = bottom + CHART.margin.bottom + CHART.axisTitleRoom + offset;
  const ticks = valueTicks(rows.map((row) => row.value));
  const x = linear([ticks[0], ticks[ticks.length - 1]], [left, right]);
  const zero = x(0);
  const thickness = Math.min(CHART.maxBar, geometry.row / 2);
  return (
    <div ref={ref} className={chartStyles.box} data-chart={"rowmarks"}>
      {width > 0 ? (
        <svg
          className={chartStyles.svg}
          width={width}
          height={height}
          role={"img"}
          aria-label={ariaLabel}
        >
          <TimeTicks
            ticks={ticks.map((tick) => ({
              x: x(tick),
              label: tickLabel(tick),
            }))}
            top={top}
            bottom={bottom}
          />
          <AxisTitles
            horizontal={xTitle}
            top={top}
            bottom={bottom}
            left={left}
            right={right}
            height={height}
          />
          <line
            className={chartStyles.zeroLine}
            x1={zero}
            x2={zero}
            y1={top}
            y2={bottom}
          />
          {rows.map((row, index) => {
            const middle = top + index * geometry.row + geometry.row / 2;
            const end = x(row.value);
            const after = row.value >= 0;
            const fill = row.hollow
              ? chartStyles.hollowDot
              : row.tone === "highlight"
                ? chartStyles.highlightFill
                : chartStyles.dataFill;
            return (
              <g
                key={row.key}
                className={chartStyles.mark}
                onPointerMove={(event) => tooltip.show(event, describe(row))}
                onPointerLeave={tooltip.hide}
              >
                <rect
                  className={chartStyles.hit}
                  x={0}
                  y={middle - geometry.row / 2}
                  width={width}
                  height={geometry.row}
                />
                <text
                  className={chartStyles.label}
                  x={0}
                  y={middle}
                  dy={"0.32em"}
                >
                  {row.label}
                </text>
                {mark === "bar" ? (
                  <rect
                    className={fill}
                    x={Math.min(zero, end)}
                    y={middle - thickness / 2}
                    width={Math.max(CHART.segmentGap, Math.abs(end - zero))}
                    height={thickness}
                    rx={CHART.barRadius}
                  />
                ) : (
                  <>
                    <line
                      className={chartStyles.grid}
                      x1={zero}
                      x2={end}
                      y1={middle}
                      y2={middle}
                    />
                    <circle
                      className={
                        row.hollow
                          ? chartStyles.hollowDot
                          : row.tone === "highlight"
                            ? chartStyles.dot
                            : chartStyles.dataDot
                      }
                      cx={end}
                      cy={middle}
                      r={geometry.dot}
                    />
                  </>
                )}
                {row.hollow ? null : (
                  <text
                    className={chartStyles.number}
                    x={end + (after ? offset : -offset)}
                    y={middle}
                    dy={"0.32em"}
                    textAnchor={after ? "start" : "end"}
                  >
                    {row.valueLabel}
                  </text>
                )}
                <text
                  className={chartStyles.axisText}
                  x={width}
                  y={middle}
                  dy={"0.32em"}
                  textAnchor={"end"}
                >
                  {row.count}
                </text>
              </g>
            );
          })}
        </svg>
      ) : null}
      {tooltip.element}
    </div>
  );
};
