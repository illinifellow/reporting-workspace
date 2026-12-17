/**
 * How many skeleton items fit the visible part of their pane, so a sketch fills the pane down to its
 * last whole item and never ends on a cut one.
 *
 * The hook reads three measurements and nothing else: the room left in the nearest scrolling
 * ancestor below the box's top edge, the height of the box's first item, and the box's own row gap.
 * One ResizeObserver watches the scrolling ancestor and the first item; it is disconnected when the
 * box unmounts or the hook stops measuring.
 */
import { useLayoutEffect, useRef, useState, type RefObject } from "react";

/**
 * Whole items of one height, spaced by one gap, that fit a given height.
 *
 * @param room - Height available to the items, in pixels; zero or less yields `min`.
 * @param item - Height of one item, in pixels; zero or less (not yet laid out) yields `min`.
 * @param gap - Space between two items, in pixels; negative counts as zero.
 * @param min - Fewest items to return, at least one.
 * @returns The whole number of items that fit, never below `min`.
 */
export const fitCount = (
  room: number,
  item: number,
  gap: number,
  min: number,
): number => {
  const floor = Math.max(1, Math.floor(min));
  if (!(room > 0) || !(item > 0)) return floor;
  const step = item + Math.max(0, gap);
  return Math.max(floor, Math.floor((room + Math.max(0, gap)) / step));
};

/**
 * The nearest ancestor that clips its content vertically, or the document's scrolling element.
 *
 * @param element - Where to start looking (its parent first).
 * @returns The element whose visible height bounds the sketch.
 */
const viewportOf = (element: HTMLElement): HTMLElement => {
  for (let node = element.parentElement; node; node = node.parentElement) {
    const { overflowY } = getComputedStyle(node);
    if (overflowY !== "visible" && overflowY !== "clip") return node;
  }
  return (document.scrollingElement ?? document.documentElement) as HTMLElement;
};

/**
 * The room the box has in its viewport: from the box's top edge to the viewport's inner bottom
 * edge (its bottom padding excluded).
 *
 * @param box - The box the items stand in.
 * @param viewport - The box's clipping ancestor.
 * @returns Height in pixels; zero or less when the box starts below the visible part.
 */
const roomOf = (box: HTMLElement, viewport: HTMLElement): number => {
  const bottom =
    viewport === document.scrollingElement
      ? window.innerHeight
      : viewport.getBoundingClientRect().top +
        viewport.clientTop +
        viewport.clientHeight -
        parseFloat(getComputedStyle(viewport).paddingBottom || "0");
  return bottom - box.getBoundingClientRect().top;
};

/** What {@link useSkeletonFit} returns. */
export interface SkeletonFit<T extends HTMLElement> {
  /** Goes on the box the repeated items stand in, as its direct children. */
  ref: RefObject<T>;
  /** How many items to draw: `min` until measured, then as many as fit. */
  count: number;
}

/**
 * Counts the skeleton items that fit their pane, re-counting whenever the pane or an item resizes.
 *
 * The box's direct children are the items; the first one is measured, so the consumer draws at
 * least `min` of them from the first render. The box's `row-gap` (or `gap`) spaces them.
 *
 * @param min - Items drawn before the first measurement and the fewest ever drawn; defaults to 1.
 * @param active - Whether to measure; `false` (content arrived) disconnects the observer.
 * @returns {@link SkeletonFit}: the ref for the box and the count.
 */
export const useSkeletonFit = <T extends HTMLElement = HTMLDivElement>(
  min = 1,
  active = true,
): SkeletonFit<T> => {
  const ref = useRef<T>(null);
  const [count, setCount] = useState(Math.max(1, Math.floor(min)));
  useLayoutEffect(() => {
    const box = ref.current;
    if (!active || !box || typeof ResizeObserver === "undefined") return;
    const viewport = viewportOf(box);
    const measure = () => {
      const item = box.firstElementChild as HTMLElement | null;
      const gap = parseFloat(getComputedStyle(box).rowGap) || 0;
      setCount(
        fitCount(
          roomOf(box, viewport),
          item?.getBoundingClientRect().height ?? 0,
          gap,
          min,
        ),
      );
    };
    const observer = new ResizeObserver(measure);
    observer.observe(viewport);
    if (box.firstElementChild) observer.observe(box.firstElementChild);
    measure();
    return () => observer.disconnect();
  }, [active, min]);
  return { ref, count };
};
