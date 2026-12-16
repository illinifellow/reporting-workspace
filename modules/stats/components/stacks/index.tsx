/**
 * Stacked columns over spans of a numeric axis: each column covers its span, its segments are the
 * series bottom to top in the caller's order, coloured by position (`--chartSeries<n>`), parted by
 * the segment gap, the top one rounded. Value ticks on the left, labelled ticks below, both axes
 * titled. Hover shows the caller's text for a column.
 */
import {
  AxisTitles,
  CHART,
  chartStyles,
  columnPath,
  linear,
  PLOT_MARGIN,
  TimeTicks,
  useTooltip,
  useWidth,
  ValueGrid,
} from "@/modules/stats/components/chart";
import { niceTicks, type ValueTick } from "@/modules/stats/transforms";

/** One stacked column: its span on the axis and one value per series, in series order. */
export interface StackDatum {
  key: string;
  from: number;
  to: number;
  values: number[];
}

/** Props of {@link Stacks}. */
interface StacksProps {
  columns: StackDatum[];
  xDomain: [number, number];
  xTicks: ValueTick[];
  yTitle: string;
  xTitle: string;
  height: number;
  /** Tooltip text of a column. */
  describe: (column: StackDatum) => string;
  ariaLabel: string;
}

/**
 * @param props - {@link StacksProps}.
 * @returns The chart.
 */
export const Stacks = ({
  columns,
  xDomain,
  xTicks,
  yTitle,
  xTitle,
  height,
  describe,
  ariaLabel,
}: StacksProps) => {
  const { ref, width } = useWidth<HTMLDivElement>();
  const tooltip = useTooltip();
  const left = PLOT_MARGIN.left + CHART.axisTitleRoom;
  const right = width - PLOT_MARGIN.right;
  const top = PLOT_MARGIN.top;
  const bottom = height - PLOT_MARGIN.bottom - CHART.axisTitleRoom;
  const total = (column: StackDatum) =>
    column.values.reduce((sum, value) => sum + value, 0);
  const ticks = niceTicks(Math.max(0, ...columns.map(total)));
  const x = linear(xDomain, [left, right]);
  const y = linear([0, ticks[ticks.length - 1]], [bottom, top]);
  return (
    <div ref={ref} className={chartStyles.box} data-chart={"stacks"}>
      {width > 0 ? (
        <svg
          className={chartStyles.svg}
          width={width}
          height={height}
          role={"img"}
          aria-label={ariaLabel}
        >
          <ValueGrid ticks={ticks} y={y} left={left} right={right} />
          <TimeTicks
            ticks={xTicks.map((tick) => ({
              x: x(tick.value),
              label: tick.label,
            }))}
            top={top}
            bottom={bottom}
          />
          <AxisTitles
            value={yTitle}
            horizontal={xTitle}
            top={top}
            bottom={bottom}
            left={left}
            right={right}
            height={height}
          />
          {columns.map((column) => {
            const slotWidth = x(column.to) - x(column.from);
            const barWidth = Math.max(
              CHART.segmentGap,
              Math.min(CHART.maxStack, slotWidth - 2 * CHART.segmentGap),
            );
            const barLeft = x(column.from) + (slotWidth - barWidth) / 2;
            const present = column.values
              .map((value, series) => ({ value, series }))
              .filter((segment) => segment.value > 0);
            let base = bottom;
            return (
              <g
                key={column.key}
                onPointerMove={(event) => tooltip.show(event, describe(column))}
                onPointerLeave={tooltip.hide}
              >
                <rect
                  className={chartStyles.hit}
                  x={x(column.from)}
                  y={top}
                  width={slotWidth}
                  height={bottom - top}
                />
                {present.map((segment, index) => {
                  const size = bottom - y(segment.value);
                  const gap = index > 0 ? CHART.segmentGap : 0;
                  const d =
                    index === present.length - 1
                      ? columnPath(barLeft, base - size, barWidth, size - gap)
                      : `M${barLeft},${base - gap}V${base - size}H${barLeft + barWidth}V${base - gap}Z`;
                  base -= size;
                  return (
                    <path
                      key={segment.series}
                      className={chartStyles.seriesFill}
                      data-series={segment.series + 1}
                      d={d}
                    />
                  );
                })}
              </g>
            );
          })}
        </svg>
      ) : null}
      {tooltip.element}
    </div>
  );
};
