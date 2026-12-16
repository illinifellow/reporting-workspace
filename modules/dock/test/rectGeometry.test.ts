/**
 * Rect comparison — the gate deciding whether the dock's re-measurement of its
 * pane slots differs enough to be worth committing.
 *
 * This is the convergence guard for the measure → setRects → re-render loop.
 * Browsers hand back subtly different floats for a layout that has not moved a
 * pixel, and under a round-then-compare a seam sitting at 100.5 measures
 * 100.4999 on one pass and 100.5001 on the next, rounds to 100 and 101, and is
 * reported CHANGED every time. The loop never settles, the dock re-measures
 * forever, and React aborts the whole application with "Maximum update depth
 * exceeded" — a blank workstation, mid-read.
 *
 * So the gate has to hold three things at once: sub-pixel jitter is equal, a
 * real move of a pixel or more is not (or genuine resizes would never commit and
 * the panes would freeze at their first geometry), and a NaN measurement is
 * never latched as "unchanged". The convergence case runs randomised jitter
 * repeatedly, which is the property the rounding bug violated rather than any
 * single pair of numbers.
 */

import {
  RECT_EPSILON_PX,
  areRectMapsEqual,
  rectsAlmostEqual,
} from "@/modules/dock/rectGeometry";
import type { Rect } from "@/modules/dock/types";

const rect = (
  top: number,
  left: number,
  width: number,
  height: number,
): Rect => ({
  top,
  left,
  width,
  height,
});

/** Comparing two rectangles. */
describe("rectsAlmostEqual", () => {
  /** Pins sub-epsilon differences equal; fails when jitter counts. */
  it("treats sub-epsilon differences on every field as equal", () => {
    expect(
      rectsAlmostEqual(rect(10, 20, 30, 40), rect(10.4, 20.4, 30.4, 40.4)),
    ).toBe(true);
  });

  /** Pins an epsilon-sized change different; fails when it is ignored. */
  it("treats a change of at least the epsilon as different", () => {
    expect(
      rectsAlmostEqual(rect(10, 0, 0, 0), rect(10 + RECT_EPSILON_PX, 0, 0, 0)),
    ).toBe(false);
    expect(rectsAlmostEqual(rect(0, 0, 30, 0), rect(0, 0, 31, 0))).toBe(false);
  });

  /** Pins NaN fields different; fails when a bad measurement latches. */
  it("reports NaN fields as different (never latches a bad measurement)", () => {
    expect(rectsAlmostEqual(rect(NaN, 0, 0, 0), rect(0, 0, 0, 0))).toBe(false);
  });
});

/** Comparing rectangle maps for the measure loop. */
describe("areRectMapsEqual — the measure-loop convergence gate", () => {
  const base = new Map<string, Rect>([
    ["a", rect(0, 0, 100.5, 200.5)],
    ["b", rect(0, 100.5, 300.4999, 200.5)],
  ]);

  /** Pins an identical re-measurement equal; fails when it is not. */
  it("returns true for an identical re-measurement", () => {
    const same = new Map(
      Array.from(base.entries()).map(([k, r]) => [k, { ...r }]),
    );
    expect(areRectMapsEqual(base, same)).toBe(true);
  });

  /** Pins a re-measurement straddling a half pixel equal; fails when it loops. */
  it("returns true when the re-measurement STRADDLES an N.5 boundary within epsilon", () => {
    const jittered = new Map<string, Rect>([
      ["a", rect(0.0001, -0.0002, 100.4999, 200.5001)],
      ["b", rect(-0.0003, 100.5002, 300.5001, 200.4998)],
    ]);
    expect(areRectMapsEqual(base, jittered)).toBe(true);
  });

  /** Pins repeated jittered measurements equal; fails when the loop never settles. */
  it("converges: repeated jittered measurements of a settled layout stay equal", () => {
    for (let i = 0; i < 25; i += 1) {
      const noise = () => (Math.random() - 0.5) * (RECT_EPSILON_PX * 0.6);
      const remeasured = new Map(
        Array.from(base.entries()).map(([k, r]) => [
          k,
          rect(
            r.top + noise(),
            r.left + noise(),
            r.width + noise(),
            r.height + noise(),
          ),
        ]),
      );
      expect(areRectMapsEqual(base, remeasured)).toBe(true);
    }
  });

  /** Pins a real move of a pixel different; fails when it is ignored. */
  it("returns false for a real move of at least a pixel (so genuine changes commit)", () => {
    const moved = new Map(base);
    moved.set("b", rect(0, 120, 280, 200.5));
    expect(areRectMapsEqual(base, moved)).toBe(false);
  });

  /** Pins a changed key set different; fails when it is ignored. */
  it("returns false when a leaf is added or removed (key-set change)", () => {
    const added = new Map(base);
    added.set("c", rect(0, 0, 50, 50));
    expect(areRectMapsEqual(base, added)).toBe(false);
    const removed = new Map(base);
    removed.delete("b");
    expect(areRectMapsEqual(base, removed)).toBe(false);
  });
});
