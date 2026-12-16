/**
 * @file The real test of the voice microphone's level strip: the pure
 * arithmetic behind it, with no canvas and no DOM in sight.
 *
 * The strip itself is decoration — it tells a radiologist the microphone is
 * hearing them — but the maths under it is fiddly enough to get wrong silently,
 * which is exactly why it was split out of the rendering module and is tested
 * here instead of through a canvas. Three properties carry the whole thing:
 *
 * - BAR COUNT is derived from the measured width as N bars plus N-1 gaps, and
 *   tracks the container as the pane is resized. Get the fencepost wrong and the
 *   last bar is clipped or a gap hangs off the end at one width in ten.
 * - THE ENVELOPE IS RESAMPLED BY PEAK, never by average: a brief loud syllable
 *   must survive being squeezed into fewer columns, since averaging is what turns
 *   a live strip into a flat line that looks like a dead microphone. Near-silence
 *   is floored to a visible hairline for the same reason — a row of gaps reads as
 *   "not recording" rather than "quiet".
 * - DEVICE-PIXEL SCALING keeps a 1px bar on a whole physical pixel. Fractional
 *   edges are antialiased into a grey smear, so lengths round and never collapse
 *   below one device pixel.
 *
 * The remaining cases are the fail-loud and degenerate edges: a non-positive
 * pitch and an empty source throw rather than producing a silently empty strip,
 * while a zero-width axis and a non-positive target return emptiness legitimately
 * — a pane can genuinely be collapsed to nothing. `parseCssLengthToPx` exists
 * because bar geometry is authored in the stylesheet in rem per project rule and
 * must be resolved to pixels before any drawing arithmetic; an unparseable token
 * returns null so the caller falls back to its default rather than drawing at NaN.
 */

import {
  MIN_BAR_AMPLITUDE,
  computeBackingStoreSize,
  deriveBarCount,
  parseCssLengthToPx,
  resampleEnvelope,
  toDevicePx,
} from "@/components/waveform/geometry";

/** The waveform's bar count, envelope, device pixels and lengths. */
describe("waveform geometry", () => {
  /** How many bars fit a width. */
  describe("deriveBarCount", () => {
    /** Pins N bars and N-1 gaps across the width; fails when the count is off. */
    it("counts N bars plus N-1 gaps across the width", () => {
      // 1px bars, 1px gaps: floor((100 + 1) / 2) = 50 → 50*1 + 49*1 = 99 ≤ 100.
      expect(deriveBarCount(100, 1, 1)).toBe(50);
      expect(deriveBarCount(200, 1, 1)).toBe(100);
      expect(deriveBarCount(9, 2, 1)).toBe(3); // floor((9+1)/3)
    });
    /** Pins the count following the width; fails when it stays fixed. */
    it("tracks the container as it resizes", () => {
      expect(deriveBarCount(700, 1, 1)).toBe(350);
      expect(deriveBarCount(1100, 1, 1)).toBe(550);
      expect(deriveBarCount(1100, 1, 1)).toBeGreaterThan(
        deriveBarCount(700, 1, 1),
      );
    });
    /** Pins zero bars for an empty width; fails when a negative width draws bars. */
    it("returns zero for an empty axis", () => {
      expect(deriveBarCount(0, 1, 1)).toBe(0);
      expect(deriveBarCount(-50, 1, 1)).toBe(0);
    });
    /** Pins a `RangeError` for a non-positive pitch; fails when it divides by zero. */
    it("throws when the pitch is not positive", () => {
      expect(() => deriveBarCount(100, 0, 0)).toThrow(RangeError);
    });
  });
  /** Resampling the envelope to the bar count. */
  describe("resampleEnvelope", () => {
    /** Pins the peak of each slice; fails when slices are averaged. */
    it("takes the peak of each slice", () => {
      expect(resampleEnvelope([0.1, 0.9, 0.2, 0.8], 2)).toEqual([0.9, 0.8]);
      expect(resampleEnvelope([0.1, 0.3, 0.2, 0.7, 0.4, 0.6], 3)).toEqual([
        0.3, 0.7, 0.6,
      ]);
    });
    /** Pins the floor for near silence; fails when silent bars vanish. */
    it("floors near-silence to the minimum so the bar stays visible", () => {
      expect(resampleEnvelope([0, 0, 0], 3)).toEqual([
        MIN_BAR_AMPLITUDE,
        MIN_BAR_AMPLITUDE,
        MIN_BAR_AMPLITUDE,
      ]);
      expect(resampleEnvelope([0.01, 0.9], 2)).toEqual([
        MIN_BAR_AMPLITUDE,
        0.9,
      ]);
    });
    /** Pins peaks clamped to one; fails when a bar overflows. */
    it("clamps peaks above one back to one", () => {
      expect(resampleEnvelope([1.5], 1)).toEqual([1]);
    });
    /** Pins upsampling by the nearest sample; fails when values interpolate. */
    it("upsamples via the nearest source sample when target exceeds source", () => {
      expect(resampleEnvelope([0.5], 3)).toEqual([0.5, 0.5, 0.5]);
    });
    /** Pins an empty result for a non-positive target; fails when bars are made. */
    it("returns an empty array for a non-positive target", () => {
      expect(resampleEnvelope([0.5], 0)).toEqual([]);
    });
    /** Pins a throw on an empty source; fails when it returns silently. */
    it("throws on an empty source", () => {
      expect(() => resampleEnvelope([], 4)).toThrow();
    });
  });
  /** Scaling to device pixels. */
  describe("device-pixel scaling", () => {
    /** Pins the backing store scaled by the ratio and rounded; fails when it blurs. */
    it("scales the backing store by the device pixel ratio", () => {
      expect(computeBackingStoreSize(100, 20, 2)).toEqual({
        width: 200,
        height: 40,
      });
      expect(computeBackingStoreSize(100, 20, 1)).toEqual({
        width: 100,
        height: 20,
      });
      expect(computeBackingStoreSize(100.4, 20, 1)).toEqual({
        width: 100,
        height: 20,
      });
      expect(computeBackingStoreSize(90, 20, 1.5)).toEqual({
        width: 135,
        height: 30,
      });
    });
    /**
     * Pins lengths rounded to whole device pixels, at least one; fails when a hairline vanishes.
     */
    it("rounds a length to whole device pixels, never below one", () => {
      expect(toDevicePx(1, 2)).toBe(2);
      expect(toDevicePx(1, 1)).toBe(1);
      expect(toDevicePx(0.4, 1)).toBe(1);
      expect(toDevicePx(1.5, 2)).toBe(3);
    });
  });
  /** Parsing CSS lengths. */
  describe("parseCssLengthToPx", () => {
    /** Pins px, rem and unitless values; fails when a unit is misread. */
    it("resolves px, rem and unitless tokens", () => {
      expect(parseCssLengthToPx("1px", 16)).toBe(1);
      expect(parseCssLengthToPx("0.0625rem", 16)).toBe(1);
      expect(parseCssLengthToPx("2rem", 16)).toBe(32);
      expect(parseCssLengthToPx("2", 16)).toBe(2);
    });
    /** Pins null for blank or unknown tokens; fails when they parse to a number. */
    it("returns null for blank or unparseable tokens", () => {
      expect(parseCssLengthToPx("", 16)).toBeNull();
      expect(parseCssLengthToPx("   ", 16)).toBeNull();
      expect(parseCssLengthToPx("auto", 16)).toBeNull();
    });
  });
});
