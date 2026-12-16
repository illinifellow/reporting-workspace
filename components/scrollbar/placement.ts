/**
 * @file Where a scrollbar thumb sits and how long it is, computed from plain numbers.
 *
 * Part of the floating scrollbar (`components/scrollbar`). No DOM here: the engine reads the
 * element's sizes and hands them in, so the arithmetic is testable under jsdom, which lays out
 * nothing. One axis is described by five numbers: the visible length, the full content length, the
 * scroll position, the rail length and the shortest thumb allowed.
 */

/** A thumb's place on one axis. */
export interface ThumbPlacement {
  /** How far the content can scroll (`content - visible`); 0 when it fits. */
  scrollRange: number;
  /** Thumb length along the rail, px, never below the minimum. */
  thumbLength: number;
  /** Distance from the rail's start to the thumb's start, px. */
  thumbStart: number;
  /** Whether the axis scrolls at all; a thumb is shown only when it does. */
  scrollable: boolean;
}

/** Overflow up to this many px counts as none (sub-pixel rounding of layout). */
const SCROLL_RANGE_TOLERANCE = 1;

/**
 * Places the thumb for one axis.
 *
 * The thumb takes the share of the rail that the visible part takes of the content, but never less
 * than `shortestThumb`, so it stays grabbable; its start maps the scroll fraction onto the rail
 * length the thumb leaves free.
 *
 * @param visibleLength - The scroller's client length on this axis.
 * @param contentLength - The scroller's scroll length on this axis.
 * @param scrollPosition - Current scroll offset; clamped into the range.
 * @param railLength - Length of the rail the thumb travels along.
 * @param shortestThumb - Minimum thumb length, px.
 * @returns The placement. When the content fits (or the rail has no length) `scrollable` is false,
 *   `thumbLength` is the whole rail and `thumbStart` is 0: the caller hides the thumb.
 */
export const placeThumb = (
  visibleLength: number,
  contentLength: number,
  scrollPosition: number,
  railLength: number,
  shortestThumb: number,
): ThumbPlacement => {
  const scrollRange = Math.max(0, contentLength - visibleLength);
  if (scrollRange <= SCROLL_RANGE_TOLERANCE || railLength <= 0)
    return {
      scrollRange,
      thumbLength: railLength,
      thumbStart: 0,
      scrollable: false,
    };
  const thumbLength = Math.max(
    shortestThumb,
    Math.min(
      railLength,
      Math.round((railLength * visibleLength) / contentLength),
    ),
  );
  const freeRail = railLength - thumbLength;
  const position = Math.min(Math.max(scrollPosition, 0), scrollRange);
  const thumbStart = freeRail > 0 ? (position / scrollRange) * freeRail : 0;
  return { scrollRange, thumbLength, thumbStart, scrollable: true };
};

/**
 * The reverse of {@link placeThumb}: the scroll position that puts the thumb's start at
 * `thumbStart`. Used when the thumb is dragged.
 *
 * @param thumbStart - Wanted distance from the rail's start to the thumb's start, px.
 * @param railLength - Rail length, px.
 * @param thumbLength - Thumb length, px.
 * @param scrollRange - How far the content can scroll.
 * @returns A scroll position within `[0, scrollRange]`; 0 when the thumb cannot move or nothing scrolls.
 */
export const scrollPositionForThumb = (
  thumbStart: number,
  railLength: number,
  thumbLength: number,
  scrollRange: number,
): number => {
  const freeRail = railLength - thumbLength;
  if (freeRail <= 0 || scrollRange <= 0) return 0;
  return Math.min(Math.max(thumbStart / freeRail, 0), 1) * scrollRange;
};
