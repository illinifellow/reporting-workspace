/**
 * Range marks side by side: each group a faint bar from its low to its high value (e.g. the middle
 * half of the cases) and a solid tick at its middle value (the median) with that value printed
 * above; the group's name and a caption below. One group may carry the highlight colour. Panels
 * that share `ticks` share the scale, so they compare by eye. Hover shows the caller's text.
 */
import type { ReactNode } from "react";
import {
  CHART,
  chartStyles,
  linear,
  PLOT_MARGIN,
  useTooltip,
  useWidth,
  ValueGrid,
} from "@/modules/stats/components/chart";
import styles from "@/modules/stats/components/ranges/index.module.scss";

/** One group: low, middle and high values, their labels and its tone. */
export interface RangeDatum {
  key: string;
  label: string;
  caption: string;
  low: number;
  middle: number;
  high: number;
  /** The middle value as printed above the mark. */
  middleLabel: string;
  tone?: "data" | "highlight";
}

/** Props of {@link Ranges}. */
interface RangesProps {
  groups: RangeDatum[];
  /** Shared value ticks (0 … max). */
  ticks: number[];
  height: number;
  /** Tooltip text of a group. */
  describe: (group: RangeDatum) => ReactNode;
  ariaLabel: string;
}

/**
 * @param props - {@link RangesProps}.
 * @returns The panel.
 */
export const Ranges = ({
  groups,
  ticks,
  height,
  describe,
  ariaLabel,
}: RangesProps) => {
  const { ref, width } = useWidth<HTMLDivElement>();
  const tooltip = useTooltip();
  const { maxMark, labelRoom } = CHART.ranges;
  const offset = CHART.labelOffset;
  const left = PLOT_MARGIN.left - offset;
  const right = width - CHART.segmentGap;
  const top = PLOT_MARGIN.top + CHART.axisTitleRoom;
  const bottom = height - labelRoom;
  const y = linear([0, ticks[ticks.length - 1]], [bottom, top]);
  const slot = (right - left) / Math.max(1, groups.length);
  const mark = Math.min(maxMark, slot / 2);
  return (
    <div ref={ref} className={chartStyles.box} data-chart={"ranges"}>
      {width > 0 ? (
        <svg
          className={chartStyles.svg}
          width={width}
          height={height}
          role={"img"}
          aria-label={ariaLabel}
        >
          <ValueGrid ticks={ticks} y={y} left={left} right={right} />
          {groups.map((group, index) => {
            const centre = left + slot * index + slot / 2;
            const middleY = y(group.middle);
            const highY = y(group.high);
            const lowY = y(group.low);
            return (
              <g
                key={group.key}
                className={chartStyles.mark}
                onPointerMove={(event) => tooltip.show(event, describe(group))}
                onPointerLeave={tooltip.hide}
              >
                <rect
                  className={chartStyles.hit}
                  x={centre - slot / 2}
                  y={top}
                  width={slot}
                  height={bottom - top}
                />
                <rect
                  className={chartStyles.band}
                  x={centre - mark / 2}
                  y={highY}
                  width={mark}
                  height={Math.max(0, lowY - highY)}
                  rx={CHART.barRadius}
                />
                <line
                  className={
                    group.tone === "highlight"
                      ? styles.middleHighlight
                      : styles.middle
                  }
                  x1={centre - mark / 2 - CHART.segmentGap}
                  x2={centre + mark / 2 + CHART.segmentGap}
                  y1={middleY}
                  y2={middleY}
                />
                <text
                  className={chartStyles.number}
                  x={centre}
                  y={highY - offset}
                  textAnchor={"middle"}
                >
                  {group.middleLabel}
                </text>
                <text
                  className={chartStyles.label}
                  x={centre}
                  y={bottom + 2 * offset}
                  textAnchor={"middle"}
                >
                  {group.label}
                </text>
                <text
                  className={chartStyles.axisText}
                  x={centre}
                  y={bottom + 4 * offset}
                  textAnchor={"middle"}
                >
                  {group.caption}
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
