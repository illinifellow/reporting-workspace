/**
 * Lines over a numeric axis: grey for data, the highlight colour for a highlighted line, an
 * optional faint band, each line named at its end; value ticks on the left with a title, labelled
 * ticks below with faint vertical grid lines. A crosshair snaps to the nearest x and the tooltip
 * shows the caller's text for that x.
 */
import {
  AxisTitles,
  CHART,
  chartStyles,
  CrosshairTip,
  linear,
  PLOT_MARGIN,
  TimeTicks,
  useCrosshair,
  useWidth,
  ValueGrid,
} from "@/modules/stats/components/chart";
import styles from "@/modules/stats/components/chart/index.module.scss";
import { niceTicks } from "@/modules/stats/transforms";

/** One line. */
export interface LineSeries {
  id: string;
  tone: "data" | "highlight";
  points: { x: number; y: number }[];
  /** Faint band around the line (e.g. median up to the 90th percentile). */
  band?: { x: number; low: number; high: number }[];
  /** Name at the line's end. */
  endLabel?: string;
}

/** Props of {@link Lines}. */
interface LinesProps {
  series: LineSeries[];
  xDomain: [number, number];
  xTicks: { value: number; label: string }[];
  yTitle: string;
  height: number;
  /** Tooltip text at an x. */
  tooltip: (x: number) => string;
  /** Tick label format of y. */
  yFormat?: (value: number) => string;
  ariaLabel: string;
}

/**
 * @param props - {@link LinesProps}.
 * @returns The chart.
 */
export const Lines = ({
  series,
  xDomain,
  xTicks,
  yTitle,
  height,
  tooltip,
  yFormat,
  ariaLabel,
}: LinesProps) => {
  const { ref, width } = useWidth<HTMLDivElement>();
  const left = PLOT_MARGIN.left + CHART.axisTitleRoom;
  const right = width - PLOT_MARGIN.right;
  const top = PLOT_MARGIN.top + CHART.axisTitleRoom;
  const bottom = height - PLOT_MARGIN.bottom;
  const highest = Math.max(
    0,
    ...series.flatMap((line) => [
      ...line.points.map((point) => point.y),
      ...(line.band ?? []).map((band) => band.high),
    ]),
  );
  const ticks = niceTicks(highest);
  const x = linear(xDomain, [left, right]);
  const y = linear([0, ticks[ticks.length - 1]], [bottom, top]);
  const xs = [
    ...new Set(series.flatMap((line) => line.points.map((point) => point.x))),
  ].sort((a, b) => a - b);
  const crosshair = useCrosshair(xs.map(x));
  const hovered = crosshair.index === null ? null : xs[crosshair.index];
  const path = (points: { x: number; y: number }[]) =>
    points
      .map((point, index) => `${index ? "L" : "M"}${x(point.x)},${y(point.y)}`)
      .join("");
  return (
    <div ref={ref} className={chartStyles.box} data-chart={"lines"}>
      {width > 0 ? (
        <svg
          className={chartStyles.svg}
          width={width}
          height={height}
          role={"img"}
          aria-label={ariaLabel}
          onPointerMove={crosshair.onPointerMove}
          onPointerLeave={crosshair.onPointerLeave}
        >
          <ValueGrid
            ticks={ticks}
            y={y}
            left={left}
            right={right}
            format={yFormat}
          />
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
            top={top}
            bottom={bottom}
            left={left}
            right={right}
            height={height}
          />
          {series.map((line) =>
            line.band && line.band.length > 1 ? (
              <path
                key={`${line.id}:band`}
                className={chartStyles.band}
                d={`${line.band
                  .map(
                    (band, index) =>
                      `${index ? "L" : "M"}${x(band.x)},${y(band.high)}`,
                  )
                  .join("")}${[...line.band]
                  .reverse()
                  .map((band) => `L${x(band.x)},${y(band.low)}`)
                  .join("")}Z`}
              />
            ) : null,
          )}
          {series.map((line) => {
            const last = line.points[line.points.length - 1];
            return (
              <g key={line.id}>
                <path
                  className={
                    line.tone === "highlight"
                      ? chartStyles.highlightLine
                      : chartStyles.dataLine
                  }
                  d={path(line.points)}
                />
                {line.points.length === 1 || line.tone === "highlight"
                  ? line.points.map((point) => (
                      <circle
                        key={point.x}
                        className={
                          line.tone === "highlight"
                            ? chartStyles.dot
                            : styles.dataDot
                        }
                        cx={x(point.x)}
                        cy={y(point.y)}
                        r={CHART.markerRadius}
                      />
                    ))
                  : null}
                {line.endLabel && last ? (
                  <text
                    className={
                      line.tone === "highlight"
                        ? chartStyles.labelHighlight
                        : chartStyles.label
                    }
                    x={Math.min(x(last.x) + CHART.labelOffset, right)}
                    y={y(last.y) - CHART.labelOffset}
                    textAnchor={
                      x(last.x) + CHART.endLabelRoom > right ? "end" : "start"
                    }
                  >
                    {line.endLabel}
                  </text>
                ) : null}
              </g>
            );
          })}
          {hovered !== null ? (
            <line
              className={chartStyles.crosshair}
              x1={x(hovered)}
              x2={x(hovered)}
              y1={top}
              y2={bottom}
            />
          ) : null}
        </svg>
      ) : null}
      {hovered !== null ? (
        <CrosshairTip x={x(hovered)} y={top} text={tooltip(hovered)} />
      ) : null}
    </div>
  );
};
