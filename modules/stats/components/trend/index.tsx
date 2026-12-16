/**
 * A trend over dates as one grey line: the highest and lowest value in the corner, date ticks with
 * faint grid lines below, and the latest point as a highlighted dot named with its value. Hover
 * shows the nearest point.
 */
import type { ReactNode } from "react";
import {
  CHART,
  chartStyles,
  CrosshairTip,
  linear,
  TimeTicks,
  useCrosshair,
  useWidth,
} from "@/modules/stats/components/chart";
import type { DateTick } from "@/modules/stats/transforms";

/** One week. */
export interface TrendPoint {
  date: string;
  value: number;
}

/** Props of {@link Trend}. */
interface TrendProps {
  points: TrendPoint[];
  height: number;
  /** Formats a value. */
  format: (value: number) => string;
  /** Corner note from the max and min (already formatted). */
  extremes: (max: string, min: string) => string;
  /** Name of the latest point after its value. */
  latestLabel: string;
  /** Axis ticks by point position, given how many fit. */
  ticksFor: (most: number) => DateTick[];
  /** Tooltip text of a point. */
  describe: (point: TrendPoint) => ReactNode;
  ariaLabel: string;
}

/**
 * @param props - {@link TrendProps}.
 * @returns The trend.
 */
export const Trend = ({
  points,
  height,
  format,
  extremes,
  latestLabel,
  ticksFor,
  describe,
  ariaLabel,
}: TrendProps) => {
  const {
    top: topMargin,
    bottom: bottomMargin,
    side,
    endRoom,
    padding,
  } = CHART.trend;
  const { ref, width } = useWidth<HTMLDivElement>();
  const values = points.map((point) => point.value);
  const low = Math.min(...values);
  const high = Math.max(...values);
  const right = width - endRoom;
  const bottom = height - bottomMargin;
  const x = linear([0, Math.max(1, points.length - 1)], [side, right]);
  const y = linear(
    [low - (high - low) * padding, high + (high - low) * padding],
    [bottom, topMargin],
  );
  const crosshair = useCrosshair(points.map((_, index) => x(index)));
  const last = points[points.length - 1];
  const hovered = crosshair.index === null ? null : points[crosshair.index];
  return (
    <div ref={ref} className={chartStyles.box} data-chart={"trend"}>
      {width > 0 && last ? (
        <svg
          className={chartStyles.svg}
          width={width}
          height={height}
          role={"img"}
          aria-label={ariaLabel}
          onPointerMove={crosshair.onPointerMove}
          onPointerLeave={crosshair.onPointerLeave}
        >
          <text
            className={chartStyles.number}
            x={side}
            y={topMargin - CHART.labelOffset}
          >
            {extremes(format(high), format(low))}
          </text>
          <TimeTicks
            ticks={ticksFor(Math.floor((right - side) / CHART.tickSpacing)).map(
              (tick) => ({
                x: x(tick.index),
                label: tick.label,
              }),
            )}
            top={topMargin}
            bottom={bottom}
          />
          <path
            className={chartStyles.dataLine}
            d={points
              .map(
                (point, index) =>
                  `${index ? "L" : "M"}${x(index)},${y(point.value)}`,
              )
              .join("")}
          />
          <circle
            className={chartStyles.dot}
            cx={x(points.length - 1)}
            cy={y(last.value)}
            r={CHART.markerRadius}
          />
          <text
            className={chartStyles.labelHighlight}
            x={x(points.length - 1) + CHART.labelOffset}
            y={y(last.value)}
            dy={"0.32em"}
          >
            {`${format(last.value)} ${latestLabel}`}
          </text>
          {crosshair.index !== null ? (
            <line
              className={chartStyles.crosshair}
              x1={x(crosshair.index)}
              x2={x(crosshair.index)}
              y1={topMargin}
              y2={bottom}
            />
          ) : null}
        </svg>
      ) : null}
      {hovered && crosshair.index !== null ? (
        <CrosshairTip
          x={x(crosshair.index)}
          y={topMargin}
          text={describe(hovered)}
        />
      ) : null}
    </div>
  );
};
