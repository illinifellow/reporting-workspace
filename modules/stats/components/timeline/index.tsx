/**
 * Work stretches on a clock axis, one row per day: each stretch a rounded pill (grey; the stretch in
 * progress in the highlight colour), breaks as a dotted hairline between them, labelled hour ticks
 * above with faint vertical grid lines, an optional "now" marker (its label under the rows, clear of the
 * hour labels). Rows can carry a label on the left (dates) and
 * be drawn compact (thin pills, no labels) when there are many. Data, labels and tooltip text come
 * through props.
 */
import classnames from "classnames";
import type { ReactNode } from "react";
import {
  CHART,
  chartStyles,
  linear,
  useTooltip,
  useWidth,
} from "@/modules/stats/components/chart";
import { clockLabel } from "@/modules/stats/transforms";

/** Minutes in an hour. */
const MINUTES_PER_HOUR = 60;

/** A stretch (`filled`, or `current` while in progress) or a break (`gap`), in minutes since midnight. */
export interface TimelineSpan {
  key: string;
  kind: "filled" | "current" | "gap";
  from: number;
  to: number;
  /** Text inside a wide enough span (duration of a stretch, "break"). */
  label: string;
}

/** One row: a day. */
export interface TimelineRow {
  key: string;
  /** Text left of the row (a date); rows without labels use the full width. */
  label?: string;
  spans: TimelineSpan[];
}

/** Props of {@link Timeline}. */
interface TimelineProps {
  rows: TimelineRow[];
  /** First and last hour of the axis. */
  frame: [number, number];
  /** Thin rows without span labels (many days). */
  compact?: boolean;
  /** Marker: minutes since midnight and its label (drawn across every row). */
  marker?: { at: number; label: string };
  /** Tooltip text of a span. */
  describe: (span: TimelineSpan, row: TimelineRow) => ReactNode;
  ariaLabel: string;
}

/**
 * @param props - {@link TimelineProps}.
 * @returns The chart.
 */
export const Timeline = ({
  rows,
  frame,
  compact = false,
  marker,
  describe,
  ariaLabel,
}: TimelineProps) => {
  const { ref, width } = useWidth<HTMLDivElement>();
  const tooltip = useTooltip();
  const geometry = CHART.timeline;
  const offset = CHART.labelOffset;
  const bar = compact ? geometry.compactBar : geometry.bar;
  const pitch = bar + (compact ? geometry.rowGap / 2 : geometry.rowGap);
  const labelled = rows.some((row) => row.label);
  const left = geometry.side + (labelled ? geometry.labelWidth : 0);
  const right = width - geometry.side;
  const top = geometry.top;
  const bottom = top + rows.length * pitch - (pitch - bar);
  // The marker's label sits under the rows, clear of the hour labels above them.
  const markerLabelY = bottom + 2 * offset;
  const height = marker ? markerLabelY + offset / 2 : bottom + offset;
  const x = linear(
    [frame[0] * MINUTES_PER_HOUR, frame[1] * MINUTES_PER_HOUR],
    [left, right],
  );
  const hours = Array.from(
    { length: frame[1] - frame[0] + 1 },
    (_, index) => frame[0] + index,
  );
  const every = Math.ceil(
    geometry.hourPitch / ((right - left) / Math.max(1, hours.length)),
  );
  const radius = Math.min(bar / 2, CHART.barRadius * 2);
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
          {hours
            .filter((_, index) => index % every === 0)
            .map((hour) => (
              <g key={hour} aria-hidden={"true"}>
                <line
                  className={chartStyles.grid}
                  x1={x(hour * MINUTES_PER_HOUR)}
                  x2={x(hour * MINUTES_PER_HOUR)}
                  y1={top - offset / 2}
                  y2={bottom}
                />
                <text
                  className={chartStyles.axisText}
                  x={x(hour * MINUTES_PER_HOUR)}
                  y={top - 1.5 * offset}
                  textAnchor={"middle"}
                >
                  {clockLabel(hour * MINUTES_PER_HOUR)}
                </text>
              </g>
            ))}
          {rows.map((row, rowIndex) => {
            const rowTop = top + rowIndex * pitch;
            const middle = rowTop + bar / 2;
            return (
              <g key={row.key}>
                {row.label ? (
                  <text
                    className={chartStyles.axisText}
                    x={geometry.side}
                    y={middle}
                    dy={"0.32em"}
                  >
                    {row.label}
                  </text>
                ) : null}
                {row.spans.map((span) => {
                  const from = x(span.from);
                  const size = Math.max(CHART.segmentGap, x(span.to) - from);
                  const fits = !compact && size > geometry.labelMinWidth;
                  const show = (event: Parameters<typeof tooltip.show>[0]) =>
                    tooltip.show(event, describe(span, row));
                  return span.kind === "gap" ? (
                    <g
                      key={span.key}
                      className={chartStyles.mark}
                      onPointerMove={show}
                      onPointerLeave={tooltip.hide}
                    >
                      <rect
                        className={chartStyles.hit}
                        x={from}
                        y={rowTop}
                        width={size}
                        height={bar}
                      />
                      <line
                        className={chartStyles.gapLine}
                        x1={from + CHART.segmentGap * 2}
                        x2={from + size - CHART.segmentGap * 2}
                        y1={middle}
                        y2={middle}
                      />
                      {fits ? (
                        <text
                          className={chartStyles.axisTitle}
                          x={from + size / 2}
                          y={middle - offset / 2}
                          textAnchor={"middle"}
                        >
                          {span.label}
                        </text>
                      ) : null}
                    </g>
                  ) : (
                    <g
                      key={span.key}
                      className={chartStyles.mark}
                      onPointerMove={show}
                      onPointerLeave={tooltip.hide}
                    >
                      <rect
                        className={classnames(
                          span.kind === "current"
                            ? chartStyles.highlightFill
                            : chartStyles.dataFill,
                        )}
                        x={from}
                        y={rowTop}
                        width={size}
                        height={bar}
                        rx={radius}
                      />
                      {fits ? (
                        <text
                          className={chartStyles.pillText}
                          x={from + size / 2}
                          y={middle}
                          dy={"0.32em"}
                          textAnchor={"middle"}
                        >
                          {span.label}
                        </text>
                      ) : null}
                    </g>
                  );
                })}
              </g>
            );
          })}
          {marker &&
          marker.at >= frame[0] * MINUTES_PER_HOUR &&
          marker.at <= frame[1] * MINUTES_PER_HOUR ? (
            <g aria-hidden={"true"}>
              <line
                className={chartStyles.markerLine}
                x1={x(marker.at)}
                x2={x(marker.at)}
                y1={top - offset / 2}
                y2={bottom + offset / 2}
              />
              <circle
                className={chartStyles.dot}
                cx={x(marker.at)}
                cy={top - offset / 2}
                r={CHART.markerRadius}
              />
              <text
                className={chartStyles.labelHighlight}
                x={x(marker.at)}
                y={markerLabelY}
                textAnchor={x(marker.at) > (left + right) / 2 ? "end" : "start"}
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
