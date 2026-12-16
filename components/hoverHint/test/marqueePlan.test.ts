/**
 * The marquee plan — the pure phase list that scrolls a hint too long for the
 * status bar's lane.
 *
 * A hint whose tail is clipped and never travels is a hint the radiologist
 * cannot finish reading, and since these hints replaced native tooltips there is
 * nowhere else to read it. So an overflowing hint ping-pongs: dwell at the
 * start, scroll to the end, dwell there, scroll back. Scroll duration is derived
 * from the overflow distance at a constant SPEED, so a long hint does not race
 * past faster than a short one — the two dwells stay fixed and only the travel
 * grows.
 *
 * Reduced motion suppresses the ANIMATION, not the reveal: the phases remain but
 * each move takes zero milliseconds, so the text steps to its tail instead of
 * tweening there. A reader who asked the operating system for less movement
 * still gets to read the whole hint.
 *
 * Text that fits yields a static plan, so nothing that need not move ever moves.
 */

import {
  buildMarqueePlan,
  MARQUEE_START_DWELL_MS,
  MARQUEE_END_DWELL_MS,
  type AnimatedMarqueePlan,
} from "@/components/hoverHint/marqueePlan";

/** The marquee plan of an overflowing hint. */
describe("buildMarqueePlan", () => {
  /** Pins a static plan when the text fits; fails when fitting text scrolls. */
  it("is static when the text fits (no overflow)", () => {
    expect(buildMarqueePlan({ overflowPx: 0 })).toEqual({ kind: "static" });
    expect(buildMarqueePlan({ overflowPx: -20 })).toEqual({ kind: "static" });
  });

  /** Pins the dwell-scroll loop for overflow; fails when the sequence changes. */
  it("builds a looping dwell/scroll/dwell/scroll sequence when it overflows", () => {
    const plan = buildMarqueePlan({
      overflowPx: 120,
      speedPxPerSec: 60,
    }) as AnimatedMarqueePlan;
    expect(plan.kind).toBe("marquee");
    expect(plan.overflowPx).toBe(120);
    expect(plan.phases).toEqual([
      { type: "dwell", offsetPx: 0, durationMs: MARQUEE_START_DWELL_MS },
      { type: "scroll", fromOffsetPx: 0, toOffsetPx: 120, durationMs: 2000 },
      { type: "dwell", offsetPx: 120, durationMs: MARQUEE_END_DWELL_MS },
      { type: "scroll", fromOffsetPx: 120, toOffsetPx: 0, durationMs: 2000 },
    ]);
  });

  /** Pins scroll time growing with distance at one speed; fails when speed varies. */
  it("scales scroll duration with the overflow distance at constant speed", () => {
    const shortPlan = buildMarqueePlan({
      overflowPx: 35,
      speedPxPerSec: 35,
    }) as AnimatedMarqueePlan;
    const longPlan = buildMarqueePlan({
      overflowPx: 350,
      speedPxPerSec: 35,
    }) as AnimatedMarqueePlan;
    const shortScroll = shortPlan.phases[1] as { durationMs: number };
    const longScroll = longPlan.phases[1] as { durationMs: number };
    expect(shortScroll.durationMs).toBe(1000);
    expect(longScroll.durationMs).toBe(10000);
  });
});
