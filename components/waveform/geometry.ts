/**
 * @file Pure geometry and resampling maths for the {@link Waveform} canvas.
 *
 * These helpers are deliberately free of DOM, canvas and React so the honest,
 * error-prone arithmetic behind a crisp bar strip — device-pixel scaling, bar
 * counting, envelope resampling and the silence floor — can be unit-tested in
 * isolation. The rendering module ({@link ../index}) owns the canvas and calls
 * into here; nothing here allocates a canvas or reads the document.
 *
 * All lengths are plain numbers of CSS or device pixels; the caller states which
 * space it is working in. The waveform draws in DEVICE pixels so a 1px bar lands
 * on a whole physical pixel and stays crisp on a 2x display.
 */

/** Default bar width in CSS pixels — a single hairline column (SoundCloud idiom). */
export const DEFAULT_BAR_WIDTH_PX = 1;
/** Default gap between bars in CSS pixels — a 50% duty cycle at the default width. */
export const DEFAULT_BAR_GAP_PX = 1;
/**
 * Lowest amplitude any bar may render at (0..1). Near-silence is floored to this
 * so a quiet bar is still a visible hairline dot and the strip never flickers
 * into gaps between louder columns.
 */
export const MIN_BAR_AMPLITUDE = 0.06;

/**
 * Clamps a value into an inclusive range.
 *
 * @param value - Number to constrain.
 * @param min - Lower bound.
 * @param max - Upper bound.
 * @returns `value` limited to `[min, max]`.
 */
export const clamp = (value: number, min: number, max: number): number =>
  value < min ? min : value > max ? max : value;

/**
 * Converts a CSS-pixel length to whole device pixels for the current display.
 *
 * Rounds so bars align to physical pixels (a fractional device-pixel edge is
 * antialiased into a grey smear), and never collapses a positive length below a
 * single device pixel so the thinnest bar or gap stays visible.
 *
 * @param cssPx - Length in CSS pixels.
 * @param devicePixelRatio - Physical pixels per CSS pixel (e.g. 2 on retina).
 * @returns Integer device-pixel length, at least 1.
 */
export const toDevicePx = (cssPx: number, devicePixelRatio: number): number =>
  Math.max(1, Math.round(cssPx * devicePixelRatio));

/**
 * Backing-store dimensions for a canvas of a given CSS size on a given display.
 *
 * The canvas element is sized in CSS via the stylesheet; its backing store must
 * be the CSS size multiplied by the device-pixel ratio so drawing happens at
 * full physical resolution.
 *
 * @param cssWidthPx - Canvas display width in CSS pixels.
 * @param cssHeightPx - Canvas display height in CSS pixels.
 * @param devicePixelRatio - Physical pixels per CSS pixel.
 * @returns Integer `{ width, height }` backing-store size in device pixels.
 */
export const computeBackingStoreSize = (
  cssWidthPx: number,
  cssHeightPx: number,
  devicePixelRatio: number,
): { width: number; height: number } => ({
  width: Math.max(0, Math.round(cssWidthPx * devicePixelRatio)),
  height: Math.max(0, Math.round(cssHeightPx * devicePixelRatio)),
});

/**
 * Number of bars that fit across an axis, derived from the width — never a
 * constant, so density stays even whether the panel is wide or narrow.
 *
 * Implements `floor((width + gap) / (barWidth + gap))`: N bars plus N−1 gaps
 * occupy `N*barWidth + (N-1)*gap`, so the `+ gap` credits the trailing gap that
 * the last bar does not need.
 *
 * @param availableWidthPx - Axis length to fill (device pixels when drawing).
 * @param barWidthPx - Width of one bar in the same space.
 * @param gapPx - Gap between adjacent bars in the same space.
 * @returns Whole number of bars that fit (0 for a zero/negative width).
 * @throws RangeError When the pitch (`barWidth + gap`) is not positive.
 */
export const deriveBarCount = (
  availableWidthPx: number,
  barWidthPx: number,
  gapPx: number,
): number => {
  const pitch = barWidthPx + gapPx;
  if (pitch <= 0)
    throw new RangeError(
      `deriveBarCount: bar pitch must be positive, got barWidth=${barWidthPx}, gap=${gapPx}.`,
    );
  if (availableWidthPx <= 0) return 0;
  return Math.max(0, Math.floor((availableWidthPx + gapPx) / pitch));
};

/**
 * Resamples a normalized envelope into a caller-owned buffer using PEAK per
 * slice, then floors each bar to `minAmplitude`. The buffer's length is the
 * target bar count, so an animation loop can resample every frame into the same
 * preallocated array and allocate nothing.
 *
 * Peak (max) is chosen over RMS because the SoundCloud look reads the peak
 * envelope of the signal: the tall transients are the whole point, and RMS would
 * average them away into a flat ribbon. Each output bar takes the maximum of its
 * slice `[floor(i*L/N), floor((i+1)*L/N))` of the source, so louder detail
 * survives as the bar count changes on resize; when upsampling (N > L) an empty
 * slice falls back to the nearest source sample.
 *
 * @param source - Source amplitudes, each expected in `[0, 1]`.
 * @param target - Destination buffer; its length is the output bar count.
 * @param minAmplitude - Silence floor applied to every bar (default {@link MIN_BAR_AMPLITUDE}).
 * @returns The same `target` buffer, filled with amplitudes in `[minAmplitude, 1]`.
 * @throws Error When `source` is empty (there is nothing to resample).
 */
export const resampleEnvelopeInto = (
  source: number[],
  target: number[],
  minAmplitude: number = MIN_BAR_AMPLITUDE,
): number[] => {
  const sourceLength = source.length;
  if (sourceLength === 0)
    throw new Error("resampleEnvelopeInto: source envelope must not be empty.");
  const targetCount = target.length;
  for (let barIndex = 0; barIndex < targetCount; barIndex += 1) {
    const start = Math.floor((barIndex * sourceLength) / targetCount);
    const end = Math.floor(((barIndex + 1) * sourceLength) / targetCount);
    let peak: number;
    if (end > start) {
      peak = source[start];
      for (let sampleIndex = start + 1; sampleIndex < end; sampleIndex += 1)
        if (source[sampleIndex] > peak) peak = source[sampleIndex];
    } else peak = source[Math.min(sourceLength - 1, start)];
    target[barIndex] = clamp(peak, minAmplitude, 1);
  }
  return target;
};

/**
 * Resamples a normalized envelope down (or up) to a target number of bars using
 * PEAK per slice, then floors each bar to {@link MIN_BAR_AMPLITUDE}. Allocates a
 * fresh array; on the hot per-frame path use {@link resampleEnvelopeInto} with a
 * reused buffer instead.
 *
 * @param source - Source amplitudes, each expected in `[0, 1]`.
 * @param targetCount - Desired number of output bars.
 * @param minAmplitude - Silence floor applied to every bar (default {@link MIN_BAR_AMPLITUDE}).
 * @returns Array of `targetCount` amplitudes, each in `[minAmplitude, 1]`.
 * @throws Error When `source` is empty (there is nothing to resample).
 */
export const resampleEnvelope = (
  source: number[],
  targetCount: number,
  minAmplitude: number = MIN_BAR_AMPLITUDE,
): number[] => {
  if (source.length === 0)
    throw new Error("resampleEnvelope: source envelope must not be empty.");
  if (targetCount <= 0) return [];
  return resampleEnvelopeInto(
    source,
    new Array<number>(targetCount),
    minAmplitude,
  );
};

/**
 * Parses a CSS length token (as read from a custom property) into CSS pixels.
 *
 * Custom properties are returned by `getComputedStyle` as their literal token
 * (`"1px"`, `"0.0625rem"`) rather than a resolved pixel value, so the style-hook
 * geometry must be resolved by hand. Supports `px`, `rem` and unitless numbers;
 * anything else, or an empty/blank token, yields `null` so the caller can fall
 * back to a default.
 *
 * @param value - Raw custom-property value (e.g. `"0.0625rem"`).
 * @param rootFontSizePx - Root element font size in CSS pixels, for `rem`.
 * @returns Length in CSS pixels, or `null` when unparseable.
 */
export const parseCssLengthToPx = (
  value: string,
  rootFontSizePx: number,
): number | null => {
  const token = value.trim();
  if (token === "") return null;
  const numeric = Number.parseFloat(token);
  if (Number.isNaN(numeric)) return null;
  if (token.endsWith("rem")) return numeric * rootFontSizePx;
  return numeric;
};
