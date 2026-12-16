/**
 * @file Thumb placement arithmetic of the floating scrollbar.
 *
 * The thumb is the reader's only sense of how much of a long list or report is left. These tests
 * fail when the thumb misstates its share of the content, vanishes to a sliver, overshoots the rail
 * or, dragged, scrolls somewhere other than where it was dropped.
 */
import {
  placeThumb,
  scrollPositionForThumb,
} from "@/components/scrollbar/placement";

describe("placeThumb", () => {
  /** Content that fits draws no thumb; fails when a thumb would show. */
  it("marks an axis whose content fits as not scrollable", () => {
    const { scrollable, thumbStart } = placeThumb(300, 300, 0, 290, 24);
    expect(scrollable).toBe(false);
    expect(thumbStart).toBe(0);
  });

  /** The thumb takes the visible share of the rail; fails when its length is off. */
  it("gives the thumb the visible share of the rail", () => {
    const { scrollable, thumbLength, thumbStart } = placeThumb(
      200,
      800,
      0,
      200,
      24,
    );
    expect(scrollable).toBe(true);
    expect(thumbLength).toBe(50);
    expect(thumbStart).toBe(0);
  });

  /** A tiny share keeps a grabbable thumb; fails when the thumb shrinks below the minimum. */
  it("never makes the thumb shorter than the minimum", () =>
    expect(placeThumb(20, 4000, 0, 200, 24).thumbLength).toBe(24));

  /** The thumb moves one way with the scroll and ends flush; fails on a jump back or a near miss. */
  it("moves the thumb forward with the scroll and ends flush with the rail", () => {
    const top = placeThumb(200, 800, 0, 200, 24);
    const middle = placeThumb(200, 800, 300, 200, 24);
    const bottom = placeThumb(200, 800, 600, 200, 24);
    expect(top.thumbStart).toBe(0);
    expect(middle.thumbStart).toBeGreaterThan(top.thumbStart);
    expect(bottom.thumbStart).toBeGreaterThan(middle.thumbStart);
    expect(bottom.thumbStart).toBeCloseTo(200 - bottom.thumbLength, 5);
  });

  /** Overscroll (rubber band) stays on the rail; fails when the thumb overshoots its end. */
  it("keeps an overscrolled thumb at the rail's end", () => {
    const { thumbStart, thumbLength } = placeThumb(200, 800, 5000, 200, 24);
    expect(thumbStart).toBeCloseTo(200 - thumbLength, 5);
  });
});

describe("scrollPositionForThumb", () => {
  /** A thumb start maps back to its scroll position; fails when the mapping is off. */
  it("maps a thumb start back to a scroll position", () =>
    expect(scrollPositionForThumb(75, 200, 50, 600)).toBeCloseTo(300, 5));

  /** Dragging past either end stops at that end; fails when the scroll leaves its range. */
  it("stops at both ends of the scroll range", () => {
    expect(scrollPositionForThumb(-100, 200, 50, 600)).toBe(0);
    expect(scrollPositionForThumb(9999, 200, 50, 600)).toBeCloseTo(600, 5);
  });

  /** No free rail or no range scrolls nowhere; fails on a division by zero. */
  it("returns 0 when the thumb cannot move or nothing scrolls", () => {
    expect(scrollPositionForThumb(50, 50, 50, 600)).toBe(0);
    expect(scrollPositionForThumb(50, 200, 50, 0)).toBe(0);
  });

  /** Placing and reversing agree; fails when a dropped thumb scrolls elsewhere. */
  it("agrees with placeThumb both ways", () => {
    const placed = placeThumb(200, 800, 240, 200, 24);
    expect(
      scrollPositionForThumb(
        placed.thumbStart,
        200,
        placed.thumbLength,
        placed.scrollRange,
      ),
    ).toBeCloseTo(240, 5);
  });
});
