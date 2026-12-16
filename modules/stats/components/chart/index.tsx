/**
 * Shared parts of every chart: the geometry from config, the width hook every SVG chart lays out
 * by, the hover tooltip, the crosshair, the horizontal value grid with its tick labels, the labelled
 * axis ticks with their faint vertical grid lines, the axis titles, linear scales and the rounded
 * column path. Charts know nothing of what they draw: data, labels and tooltip text come through
 * props, colours through the `--chart*` tokens. Numbers on axes are set in `--monoFont`.
 */
import {
  useCallback,
  useLayoutEffect,
  useRef,
  useState,
  type PointerEvent,
  type ReactNode,
} from "react";
import { usePresence } from "@/components/presence";
import styles from "@/modules/stats/components/chart/index.module.scss";
import { STATS_CONFIG } from "@/modules/stats/config";
import { tickLabel } from "@/modules/stats/transforms";

/** Chart geometry (pixels) from the module config. */
export const CHART = STATS_CONFIG.chart;

/** Inner margins of a plot: room for value labels on the left and time labels below. */
export const PLOT_MARGIN = CHART.margin;

/**
 * Width of an element, kept current as it resizes.
 *
 * @returns A ref for the element and its width in pixels (0 before the first layout).
 */
export const useWidth = <TElement extends HTMLElement>() => {
  const ref = useRef<TElement>(null);
  const [width, setWidth] = useState(0);
  useLayoutEffect(() => {
    const element = ref.current;
    if (!element) return;
    setWidth(element.clientWidth);
    const observer = new ResizeObserver(([entry]) =>
      setWidth(Math.round(entry.contentRect.width)),
    );
    observer.observe(element);
    return () => observer.disconnect();
  }, []);
  return { ref, width };
};

/** A tooltip on screen: its anchor inside the chart box and its text. */
interface TipState {
  x: number;
  y: number;
  text: ReactNode;
}

/**
 * Hover tooltip of one chart: marks call `show` with their text; the box follows the pointer.
 *
 * @returns `show(event, text)`, `hide()`, and the tooltip element to render inside the chart's
 *   relatively positioned box.
 */
export const useTooltip = () => {
  const [tip, setTip] = useState<TipState | null>(null);
  const show = useCallback((event: PointerEvent<Element>, text: ReactNode) => {
    const box = (event.currentTarget as Element)
      .closest("[data-chart]")
      ?.getBoundingClientRect();
    if (!box) return;
    setTip({
      x: event.clientX - box.left,
      y: event.clientY - box.top,
      text,
    });
  }, []);
  const hide = useCallback(() => setTip(null), []);
  // The last tip stays drawn while it fades out.
  const lastTip = useRef<TipState | null>(null);
  if (tip) lastTip.current = tip;
  const presence = usePresence<HTMLDivElement>(tip !== null);
  const drawn = tip ?? lastTip.current;
  const element =
    presence.mounted && drawn ? (
      <div
        ref={presence.ref}
        {...presence.exitProps}
        className={styles.tooltip}
        style={{ left: drawn.x, top: drawn.y }}
        role={"status"}
      >
        {drawn.text}
      </div>
    ) : null;
  return { show, hide, element };
};

/** Props of {@link ValueGrid}. */
interface ValueGridProps {
  ticks: number[];
  /** Maps a value to its y. */
  y: (value: number) => number;
  left: number;
  right: number;
  /** Formats a tick label. */
  format?: (value: number) => string;
}

/**
 * Horizontal grid lines with their value labels on the left.
 *
 * @param props - {@link ValueGridProps}.
 * @returns SVG group.
 */
export const ValueGrid = ({
  ticks,
  y,
  left,
  right,
  format = tickLabel,
}: ValueGridProps) => (
  <g aria-hidden={"true"}>
    {ticks.map((tick) => (
      <g key={tick}>
        <line
          className={styles.grid}
          x1={left}
          x2={right}
          y1={y(tick)}
          y2={y(tick)}
        />
        <text
          className={styles.axisText}
          x={left - 8}
          y={y(tick)}
          dy={"0.32em"}
          textAnchor={"end"}
        >
          {format(tick)}
        </text>
      </g>
    ))}
  </g>
);

/** Props of {@link TimeTicks}. */
interface TimeTicksProps {
  ticks: { x: number; label: string; strong?: boolean }[];
  top: number;
  bottom: number;
}

/**
 * Labelled ticks of a time axis with faint vertical grid lines.
 *
 * @param props - {@link TimeTicksProps}; `strong` sets a label in the highlight colour.
 * @returns SVG group.
 */
export const TimeTicks = ({ ticks, top, bottom }: TimeTicksProps) => (
  <g aria-hidden={"true"}>
    {ticks.map((tick) => (
      <g key={`${tick.x}:${tick.label}`}>
        <line
          className={styles.grid}
          x1={tick.x}
          x2={tick.x}
          y1={top}
          y2={bottom}
        />
        <text
          className={tick.strong ? styles.axisStrong : styles.axisText}
          x={tick.x}
          y={bottom + 2 * CHART.labelOffset}
          textAnchor={"middle"}
        >
          {tick.label}
        </text>
      </g>
    ))}
  </g>
);

/**
 * Tracks the pointer over a plot for a crosshair.
 *
 * @param xs - Data x positions in pixels.
 * @returns The index of the nearest position (or `null`) and pointer handlers for the plot.
 */
export const useCrosshair = (xs: number[]) => {
  const [index, setIndex] = useState<number | null>(null);
  const onPointerMove = (event: PointerEvent<SVGElement>) => {
    const box = event.currentTarget.getBoundingClientRect();
    const x = event.clientX - box.left;
    let best: number | null = null;
    xs.forEach((value, position) => {
      if (best === null || Math.abs(value - x) < Math.abs(xs[best] - x))
        best = position;
    });
    setIndex(best);
  };
  return { index, onPointerMove, onPointerLeave: () => setIndex(null) };
};

/**
 * Linear scale.
 *
 * @param domain - Data interval.
 * @param range - Pixel interval.
 * @returns Value → pixel.
 */
export const linear =
  ([d0, d1]: [number, number], [r0, r1]: [number, number]) =>
  (value: number) =>
    d1 === d0 ? (r0 + r1) / 2 : r0 + ((value - d0) / (d1 - d0)) * (r1 - r0);

/** Class names of the shared chart look, for marks the charts draw themselves. */
export const chartStyles = styles;

/**
 * Path of a column with a rounded top and a square base.
 *
 * @param x - Left.
 * @param y - Top.
 * @param width - Width.
 * @param height - Height (0 or less draws nothing).
 * @param radius - Corner radius, clamped to the column.
 * @returns SVG path data.
 */
export const columnPath = (
  x: number,
  y: number,
  width: number,
  height: number,
  radius = CHART.barRadius,
): string => {
  if (height <= 0 || width <= 0) return "";
  const r = Math.min(radius, width / 2, height);
  return `M${x},${y + height}V${y + r}Q${x},${y} ${x + r},${y}H${x + width - r}Q${x + width},${y} ${x + width},${y + r}V${y + height}Z`;
};

/** Props of {@link AxisTitles}. */
interface AxisTitlesProps {
  /** Title of the value axis, set vertically on the left. */
  value?: string;
  /** Title of the horizontal axis, centred below. */
  horizontal?: string;
  top: number;
  bottom: number;
  left: number;
  right: number;
  height: number;
}

/**
 * Axis titles of a plot.
 *
 * @param props - {@link AxisTitlesProps}.
 * @returns SVG group.
 */
export const AxisTitles = ({
  value,
  horizontal,
  top,
  bottom,
  left,
  right,
  height,
}: AxisTitlesProps) => (
  <g aria-hidden={"true"}>
    {value ? (
      <text
        className={styles.axisTitle}
        transform={`translate(${CHART.axisTitleRoom - CHART.segmentGap} ${(top + bottom) / 2}) rotate(-90)`}
        textAnchor={"middle"}
      >
        {value}
      </text>
    ) : null}
    {horizontal ? (
      <text
        className={styles.axisTitle}
        x={(left + right) / 2}
        y={height - 4}
        textAnchor={"middle"}
      >
        {horizontal}
      </text>
    ) : null}
  </g>
);

/** Props of {@link CrosshairTip}. */
interface CrosshairTipProps {
  x: number;
  y: number;
  text: ReactNode;
}

/**
 * The tooltip of a crosshair, anchored above the hovered x.
 *
 * @param props - {@link CrosshairTipProps}.
 * @returns The tooltip.
 */
export const CrosshairTip = ({ x, y, text }: CrosshairTipProps) => (
  <div className={styles.tooltip} style={{ left: x, top: y }} role={"status"}>
    {text}
  </div>
);
