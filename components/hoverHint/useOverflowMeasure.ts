"use client";
/**
 * @file components/hoverHint/useOverflowMeasure — reactive overflow measurement.
 *
 * Reports, in pixels, how much a content element overflows its clipping
 * container (`0` when it fits). It exists so the status-bar hint decides whether
 * to marquee-scroll from the REAL measured widths — never a character count or a
 * magic length threshold — and stays reactive: a `ResizeObserver` on both the
 * container and the content re-measures live when the pane/window resizes or the
 * text changes, so the same hint switches between static and scrolling as the
 * available space grows or shrinks. The observer is disconnected on unmount and
 * whenever the observed refs/text change; there is no polling.
 *
 * Key dependencies: React refs + `ResizeObserver` (guarded for SSR/jsdom).
 */
import { useEffect, useState, type RefObject } from "react";

/**
 * Measures how far `contentRef` overflows `containerRef`, reactively.
 *
 * Re-measures on mount, whenever `measureKey` changes (e.g. the hint text), and
 * on any container/content resize. State only updates when the value moves by a
 * sub-pixel margin, so identical measurements never churn renders.
 *
 * @param containerRef - The clipping viewport whose inner width is the budget. Holds `null`
 *   until the element mounts and again after it unmounts, which the effect checks for before
 *   measuring; passing a ref that is currently empty yields `0` rather than throwing.
 * @param contentRef - The content whose `scrollWidth` is compared to the budget. Same nullability
 *   as `containerRef`, and the same behaviour when empty.
 * @param measureKey - A value that, when changed, forces a fresh measurement.
 * @returns The overflow in pixels (`content.scrollWidth - container.clientWidth`), clamped at `0`.
 */
export const useOverflowMeasure = (
  containerRef: RefObject<HTMLElement | null>,
  contentRef: RefObject<HTMLElement | null>,
  measureKey: unknown,
): number => {
  const [overflowPx, setOverflowPx] = useState(0);
  useEffect(() => {
    const container = containerRef.current;
    const content = contentRef.current;
    if (!container || !content) return;
    const measure = () => {
      const nextOverflowPx = Math.max(
        0,
        content.scrollWidth - container.clientWidth,
      );
      setOverflowPx((previous) =>
        Math.abs(previous - nextOverflowPx) > 0.5 ? nextOverflowPx : previous,
      );
    };
    measure();
    if (typeof ResizeObserver === "undefined") return;
    const resizeObserver = new ResizeObserver(measure);
    resizeObserver.observe(container);
    resizeObserver.observe(content);
    return () => resizeObserver.disconnect();
  }, [containerRef, contentRef, measureKey]);
  return overflowPx;
};
