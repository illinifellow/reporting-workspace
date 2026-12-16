/**
 * Spans on a clock axis: filled spans as grey bars with a label above when it fits, gap spans
 * named below when they fit; hour ticks with faint grid lines; a highlighted marker line with its
 * label. Hover shows the caller's text for a span.
 */
import {
  CHART,
  chartStyles,
  linear,
  TimeTicks,
  useTooltip,
  useWidth,
} from "@/modules/stats/components/chart";
import { clockLabel } from "@/modules/stats/transforms";

/** Minutes in an hour. */
const MINUTES_PER_HOUR = 60;

/** One span in minutes since midnight. */
export interface TimelineSpan {
  key: string;
  kind: "filled" | "gap";
  from: number;
  to: number;
  /** Label above a filled span or below a gap, shown when it fits. */
  label: string;
}

/** Props of {@link Timeline}. */
interface TimelineProps {
  spans: TimelineSpan[];
  /** First and last hour of the axis. */
  frame: [number, number];
  /** Marker: minutes since midnight and its label. */
  marker?: { at: number; label: string };
  /** Tooltip text of a span. */
  describe: (span: TimelineSpan) => string;
  ariaLabel: string;
}

/**
 * @param props - {@link TimelineProps}.
 * @returns The timeline.
 */
export const Timeline = ({
  spans,
  frame,
  marker,
  describe,
  ariaLabel,
}: TimelineProps) => {
  const { ref, width } = useWidth<HTMLDivElement>();
  const tooltip = useTooltip();
  const { top, bar, height, side, labelMinWidth, hourPitch } = CHART.timeline;
  const offset = CHART.labelOffset;
  const x = linear(
    [frame[0] * MINUTES_PER_HOUR, frame[1] * MINUTES_PER_HOUR],
    [side, width - side],
  );
  const hours = Array.from(
    { length: frame[1] - frame[0] + 1 },
    (_, index) => frame[0] + index,
  );
  const every = Math.ceil(hourPitch / ((width - 2 * side) / hours.length));
  const bottom = height - CHART.margin.bottom;
  return (
    <div ref={ref} className={chartStyles.box} data-chart={"timeline"}>
      {width > 0 ? (
        <svg
          className={chartStyles.svg}
          width={width}
          height={height}
          role={"img"}
          aria-label={ariaLabel}
        >
          <TimeTicks
            ticks={hours
              .filter((_, index) => index % every === 0)
              .map((hour) => ({
                x: x(hour * MINUTES_PER_HOUR),
                label: clockLabel(hour * MINUTES_PER_HOUR),
              }))}
            top={top - 2 * offset}
            bottom={bottom}
          />
          {spans.map((span) => {
            const from = x(span.from);
            const size = Math.max(CHART.segmentGap, x(span.to) - from);
            const fits = size > labelMinWidth;
            return (
              <g
                key={span.key}
                onPointerMove={(event) => tooltip.show(event, describe(span))}
                onPointerLeave={tooltip.hide}
              >
                <rect
                  className={
                    span.kind === "filled"
                      ? chartStyles.dataFill
                      : chartStyles.hit
                  }
                  x={from}
                  y={top}
                  width={size}
                  height={bar}
                  rx={CHART.barRadius}
                />
                {fits ? (
                  <text
                    className={
                      span.kind === "filled"
                        ? chartStyles.number
                        : chartStyles.axisTitle
                    }
                    x={from + size / 2}
                    y={
                      span.kind === "filled"
                        ? top - offset
                        : top + bar + 2 * offset
                    }
                    textAnchor={"middle"}
                  >
                    {span.label}
                  </text>
                ) : null}
              </g>
            );
          })}
          {marker &&
          marker.at >= frame[0] * MINUTES_PER_HOUR &&
          marker.at <= frame[1] * MINUTES_PER_HOUR ? (
            <g>
              <line
                className={chartStyles.highlightLine}
                x1={x(marker.at)}
                x2={x(marker.at)}
                y1={top - 2 * offset}
                y2={top + bar + offset / 2}
              />
              <text
                className={chartStyles.labelHighlight}
                x={x(marker.at) + offset}
                y={top - offset}
              >
                {marker.label}
              </text>
            </g>
          ) : null}
        </svg>
      ) : null}
      {tooltip.element}
    </div>
  );
};
