/**
 * @file components/hoverHint/marqueePlan — the pure state-machine that decides
 * how a status-bar hint behaves for a given overflow.
 *
 * Separated from the DOM-driving display so the fits-vs-overflows decision and
 * the ping-pong phase sequence are unit-testable without measuring real widths
 * (jsdom cannot). {@link buildMarqueePlan} turns a measured overflow and the
 * tuning constants into either a STATIC plan (the hint fits its lane) or a
 * MARQUEE plan: a looping dwell → scroll-to-end → dwell → scroll-back sequence
 * the display runs imperatively with `requestAnimationFrame`.
 *
 * Offset convention: an offset is how far the text has scrolled LEFT, in pixels,
 * in `[0, overflowPx]`. The display renders it as `translateX(-offset)`.
 *
 * Key dependencies: none (pure).
 */

/**
 * Default scroll speed, in pixels per second, for the marquee. Slow and linear
 * so the tail stays readable and the motion never reads as jittery.
 */
export const MARQUEE_SPEED_PX_PER_SEC = 35;

/**
 * Dwell at the START of a hint (fully readable, left-aligned) before scrolling,
 * in milliseconds.
 */
export const MARQUEE_START_DWELL_MS = 3000;

/**
 * Dwell at the END of a hint (tail fully revealed) before scrolling back, in
 * milliseconds.
 */
export const MARQUEE_END_DWELL_MS = 3000;

/**
 * A hold phase: the text rests at a fixed `offsetPx` for `durationMs`.
 */
export interface MarqueeDwellPhase {
  type: "dwell";
  /** Fixed scroll offset held during the dwell. */
  offsetPx: number;
  /** How long to hold, in milliseconds. */
  durationMs: number;
}

/**
 * A scroll phase: the text moves linearly from `fromOffsetPx` to `toOffsetPx`.
 */
export interface MarqueeScrollPhase {
  type: "scroll";
  /** Scroll offset at the start of the phase. */
  fromOffsetPx: number;
  /** Scroll offset at the end of the phase. */
  toOffsetPx: number;
  /** Phase duration, in milliseconds, derived from distance / speed. */
  durationMs: number;
}

/**
 * One step of a marquee sequence.
 */
export type MarqueePhase = MarqueeDwellPhase | MarqueeScrollPhase;

/**
 * A hint that fits its lane and needs no motion: the display renders it at offset
 * 0 with no edge fades. An overflowing hint never gets this plan — it always
 * animates, so the tail stays reachable.
 */
export interface StaticMarqueePlan {
  kind: "static";
}

/**
 * A hint that overflows and animates: the display loops `phases` forever.
 */
export interface AnimatedMarqueePlan {
  kind: "marquee";
  /** Total distance the text can scroll (the overflow amount), in pixels. */
  overflowPx: number;
  /** The looping dwell/scroll sequence. */
  phases: MarqueePhase[];
}

/**
 * The behavior of one hint: static or animated.
 */
export type MarqueePlan = StaticMarqueePlan | AnimatedMarqueePlan;

/**
 * Inputs to {@link buildMarqueePlan}.
 */
export interface MarqueePlanInput {
  /** Measured overflow (`trackWidth - viewportWidth`); `<= 0` means it fits. */
  overflowPx: number;
  /** Scroll speed in px/s; defaults to {@link MARQUEE_SPEED_PX_PER_SEC}. */
  speedPxPerSec?: number;
  /** Start dwell in ms; defaults to {@link MARQUEE_START_DWELL_MS}. */
  startDwellMs?: number;
  /** End dwell in ms; defaults to {@link MARQUEE_END_DWELL_MS}. */
  endDwellMs?: number;
}

/**
 * Decides how a hint behaves from its measured overflow.
 *
 * - Fits (`overflowPx <= 0`) → static, no fade.
 * - Overflows → a looping ping-pong: dwell at start, move to end, dwell at end,
 *   move back. The moves are linear scrolls of `overflowPx / speed`, so a long hint
 *   takes proportionally longer at one constant, readable speed.
 *
 * @param input - {@link MarqueePlanInput}.
 * @returns The {@link MarqueePlan} for this hint.
 */
export const buildMarqueePlan = ({
  overflowPx,
  speedPxPerSec = MARQUEE_SPEED_PX_PER_SEC,
  startDwellMs = MARQUEE_START_DWELL_MS,
  endDwellMs = MARQUEE_END_DWELL_MS,
}: MarqueePlanInput): MarqueePlan => {
  if (overflowPx <= 0) return { kind: "static" };
  /** Time to traverse the overflow once, at a constant readable speed. */
  const scrollDurationMs = Math.max(
    1,
    Math.round((overflowPx / speedPxPerSec) * 1000),
  );
  return {
    kind: "marquee",
    overflowPx,
    phases: [
      { type: "dwell", offsetPx: 0, durationMs: startDwellMs },
      {
        type: "scroll",
        fromOffsetPx: 0,
        toOffsetPx: overflowPx,
        durationMs: scrollDurationMs,
      },
      { type: "dwell", offsetPx: overflowPx, durationMs: endDwellMs },
      {
        type: "scroll",
        fromOffsetPx: overflowPx,
        toOffsetPx: 0,
        durationMs: scrollDurationMs,
      },
    ],
  };
};
