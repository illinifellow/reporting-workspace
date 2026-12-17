/**
 * Columns along a category axis: one grey for data, the highlight colour for highlighted columns,
 * an optional dashed reference line named at its end, value ticks on the left, labelled ticks
 * below with faint vertical grid lines, and a label under each highlighted column. Hover shows the
 * text the caller gives for a column.
 */
import {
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
import {
  niceTicks,
  type ColumnDatum,
  type DateTick,
} from "@/modules/stats/transforms";

/** Props of {@link Columns}. */
interface ColumnsProps {
  bars: ColumnDatum[];
  height: number;
  /** Axis ticks by column position, given how many fit. */
  ticksFor: (most: number) => DateTick[];
  /** Whether values are whole numbers (integer value ticks). */
  integer?: boolean;
  /** Reference line: its value and its name (with the number). */
  reference?: { value: number; label: string };
  /** Label under each highlighted column. */
  highlightLabel?: string;
  /** Tooltip text of a column. */
  describe: (bar: ColumnDatum) => string;
  ariaLabel: string;
}

/**
 * @param props - {@link ColumnsProps}.
 * @returns The chart.
 */
export const Columns = ({
  bars,
  height,
  ticksFor,
  integer = false,
  reference,
  highlightLabel,
  describe,
  ariaLabel,
}: ColumnsProps) => {
  const { ref, width } = useWidth<HTMLDivElement>();
  const tooltip = useTooltip();
  const left = PLOT_MARGIN.left;
  const right = width - PLOT_MARGIN.right;
  const top = PLOT_MARGIN.top + CHART.axisTitleRoom;
  const bottom = height - PLOT_MARGIN.bottom;
  const ticks = niceTicks(
    Math.max(reference?.value ?? 0, ...bars.map((bar) => bar.value)),
    CHART.valueTicks,
    integer,
  );
  const y = linear([0, ticks[ticks.length - 1]], [bottom, top]);
  const slot = (right - left) / Math.max(1, bars.length);
  const barWidth = Math.max(
    CHART.segmentGap,
    Math.min(CHART.maxBar, slot - CHART.segmentGap),
  );
  const centre = (index: number) => left + slot * index + slot / 2;
  const highlighted = bars.flatMap((bar, index) =>
    bar.highlight ? [index] : [],
  );
  const axisTicks = [
    ...ticksFor(Math.floor((right - left) / CHART.tickSpacing))
      .filter((tick) =>
        highlighted.every(
          (index) =>
            Math.abs(centre(tick.index) - centre(index)) >= CHART.tickSpacing,
        ),
      )
      .map((tick) => ({ x: centre(tick.index), label: tick.label })),
    ...(highlightLabel
      ? highlighted.map((index) => ({
          x: centre(index),
          label: highlightLabel,
          strong: true,
        }))
      : []),
  ];
  return (
    <div ref={ref} className={chartStyles.box} data-chart={"columns"}>
      {width > 0 ? (
        <svg
          className={chartStyles.svg}
          width={width}
          height={height}
          role={"img"}
          aria-label={ariaLabel}
        >
          <ValueGrid ticks={ticks} y={y} left={left} right={right} />
          <TimeTicks ticks={axisTicks} top={top} bottom={bottom} />
          {bars.map((bar, index) => (
            <g
              key={bar.key}
              className={chartStyles.mark}
              onPointerMove={(event) => tooltip.show(event, describe(bar))}
              onPointerLeave={tooltip.hide}
            >
              <rect
                className={chartStyles.hit}
                x={left + slot * index}
                y={top}
                width={slot}
                height={bottom - top}
              />
              <path
                className={
                  bar.highlight
                    ? chartStyles.highlightFill
                    : chartStyles.dataFill
                }
                d={columnPath(
                  centre(index) - barWidth / 2,
                  y(bar.value),
                  barWidth,
                  bottom - y(bar.value),
                )}
                aria-label={describe(bar)}
              />
            </g>
          ))}
          {reference && reference.value > 0 ? (
            <g>
              <line
                className={chartStyles.reference}
                x1={left}
                x2={right}
                y1={y(reference.value)}
                y2={y(reference.value)}
              />
              <text
                className={chartStyles.label}
                x={right}
                y={y(reference.value) - CHART.margin.top / 2}
                textAnchor={"end"}
              >
                {reference.label}
              </text>
            </g>
          ) : null}
        </svg>
      ) : null}
      {tooltip.element}
    </div>
  );
};
