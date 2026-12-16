"use client";
/**
 * @file Universal waveform strip rendered on a canvas.
 *
 * A dense row of narrow vertical bars painted on a single `<canvas>` — hundreds of 1px DOM
 * nodes would be both a layout-performance and a sub-pixel problem. A pure visualizer of an
 * amplitude envelope: it owns no audio, no strings, no animation model and no knowledge of
 * where it is used. Bar geometry and colour arrive from CSS (`--waveformBarWidth`,
 * `--waveformBarGap`, `--waveformBarColor`, colour also inheriting from `color`). The bars
 * stand where they are and change only in height, so the strip reads as a level meter
 * rather than a scrolling track.
 *
 * TWO PAINT ENTRY POINTS, DELIBERATELY SPLIT. MEASURE reads geometry from the DOM and
 * repaints; it is the only path that touches `getComputedStyle`, so it stays off the hot
 * loop. PAINT, driven per frame through the imperative {@link WaveformHandle}, takes a fresh
 * envelope and redraws into the geometry the last measure resolved, resampling into a reused
 * buffer so nothing is allocated per frame and React never re-renders.
 *
 * CRISPNESS: bars must land on whole DEVICE pixels or they smear, so all drawing arithmetic
 * is in device pixels (backing store at `cssSize * devicePixelRatio`, x-positions snapped).
 * The authored CSS stays in rem per project rule; the px lives only inside the drawing code,
 * which is the one place a physical pixel is the honest unit — do not move it into the
 * stylesheet.
 *
 * The bar count is re-derived from the measured width on every resize and whenever the
 * device-pixel ratio changes, and the envelope resampled to it. The observers are torn down
 * on unmount; the component owns no loop of its own.
 */
import { forwardRef, useEffect, useImperativeHandle, useRef } from "react";
import {
  DEFAULT_BAR_GAP_PX,
  DEFAULT_BAR_WIDTH_PX,
  MIN_BAR_AMPLITUDE,
  clamp,
  computeBackingStoreSize,
  deriveBarCount,
  parseCssLengthToPx,
  resampleEnvelopeInto,
  toDevicePx,
} from "@/components/waveform/geometry";
import styles from "@/components/waveform/index.module.scss";

/**
 * Resolved, per-measure drawing geometry cached between frames so painting
 * allocates nothing. Recomputed on resize / device-pixel-ratio change.
 */
interface WaveformRenderState {
  /** Bar width in device pixels (integer, ≥1). */
  deviceBarWidth: number;
  /** Distance between adjacent bar left edges in device pixels (integer, ≥2). */
  devicePitch: number;
  /** Backing-store height in device pixels. */
  backingHeight: number;
  /** Number of bars currently drawn. */
  barCount: number;
  /** Reused per-bar amplitude buffer (length {@link barCount}); resampled in place each paint. */
  bars: number[];
  /** Resolved bar fill colour (computed `color`). */
  color: string;
}

/**
 * Imperative drawing handles built once per mount and shared between the effects,
 * so a single code path owns the canvas.
 */
interface WaveformController {
  /** Re-reads the box + style hooks, rescales the backing store, re-derives count, repaints. */
  measure: () => void;
  /** Repaints in place from a fresh envelope using the last measured geometry. */
  setAmplitudes: (next: number[]) => void;
}

/**
 * Imperative handle exposed via `ref` for driving the strip frame-by-frame
 * without a React render — the animation cadence and the data model live in the
 * consumer, not here.
 */
export interface WaveformHandle {
  /**
   * Replace the painted envelope immediately, repainting in place. The envelope
   * is resampled (peak per slice) to the current bar count; geometry is untouched.
   */
  setAmplitudes: (amplitudes: number[]) => void;
}

/**
 * Props for {@link Waveform}.
 */
export interface WaveformProps {
  /**
   * Source amplitude envelope, each value expected in `[0, 1]`. Resampled (peak
   * per slice) to the width-derived bar count and painted whenever it changes.
   * For animation, push frames through the {@link WaveformHandle} ref instead of
   * re-rendering with a new array. Must be non-empty.
   */
  amplitudes: number[];
  /** Extra class applied to the canvas (supplies the box size and style hooks). */
  className?: string;
}

/**
 * Canvas waveform strip.
 *
 * Renders {@link WaveformProps.amplitudes} as a crisp, width-derived row of
 * narrow bars whose heights track the envelope in place. All look (bar width,
 * gap, colour) is supplied by the consumer through CSS, so the component names no
 * call site; animation, if any, is pushed frame-by-frame through the ref.
 *
 * @param props - {@link WaveformProps}.
 * @param ref - Receives a {@link WaveformHandle} for per-frame pushes.
 * @returns The canvas element hosting the waveform.
 */
export const Waveform = forwardRef<WaveformHandle, WaveformProps>(
  ({ amplitudes, className }, ref) => {
    const canvasRef = useRef<HTMLCanvasElement>(null);
    const controllerRef = useRef<WaveformController | null>(null);
    const amplitudesRef = useRef(amplitudes);
    const hasMountedRef = useRef(false);
    amplitudesRef.current = amplitudes;
    useImperativeHandle(
      ref,
      () => ({
        setAmplitudes: (next: number[]) =>
          controllerRef.current?.setAmplitudes(next),
      }),
      [],
    );
    useEffect(() => {
      const canvas = canvasRef.current;
      if (!canvas) return;
      const context = canvas.getContext("2d");
      const stateRef: { current: WaveformRenderState | null } = {
        current: null,
      };
      /**
       * Draws the current `bars` buffer into the resolved geometry. Silence is
       * floored to a hairline (the buffer is pre-floored by the resample) and the
       * bar is vertically centred; nothing about x depends on time, so the strip
       * stays put.
       */
      const draw = () => {
        const state = stateRef.current;
        if (!context || !state) return;
        const {
          deviceBarWidth,
          devicePitch,
          backingHeight,
          barCount,
          bars,
          color,
        } = state;
        context.clearRect(0, 0, canvas.width, canvas.height);
        context.fillStyle = color;
        for (let barIndex = 0; barIndex < barCount; barIndex += 1) {
          const amplitude = clamp(bars[barIndex], MIN_BAR_AMPLITUDE, 1);
          const barHeight = Math.max(1, Math.round(amplitude * backingHeight));
          const y = Math.round((backingHeight - barHeight) / 2);
          context.fillRect(
            barIndex * devicePitch,
            y,
            deviceBarWidth,
            barHeight,
          );
        }
      };
      const measure = () => {
        const { width: cssWidth, height: cssHeight } =
          canvas.getBoundingClientRect();
        const devicePixelRatio = window.devicePixelRatio || 1;
        const rootFontSizePx =
          Number.parseFloat(
            getComputedStyle(document.documentElement).fontSize,
          ) || 16;
        const computed = getComputedStyle(canvas);
        const barWidthPx =
          parseCssLengthToPx(
            computed.getPropertyValue("--waveformBarWidth"),
            rootFontSizePx,
          ) ?? DEFAULT_BAR_WIDTH_PX;
        const gapPx =
          parseCssLengthToPx(
            computed.getPropertyValue("--waveformBarGap"),
            rootFontSizePx,
          ) ?? DEFAULT_BAR_GAP_PX;
        const backing = computeBackingStoreSize(
          cssWidth,
          cssHeight,
          devicePixelRatio,
        );
        if (canvas.width !== backing.width) canvas.width = backing.width;
        if (canvas.height !== backing.height) canvas.height = backing.height;
        const deviceBarWidth = toDevicePx(barWidthPx, devicePixelRatio);
        const deviceGap = toDevicePx(gapPx, devicePixelRatio);
        const barCount = deriveBarCount(
          backing.width,
          deviceBarWidth,
          deviceGap,
        );
        const bars = new Array<number>(barCount);
        resampleEnvelopeInto(amplitudesRef.current, bars);
        stateRef.current = {
          deviceBarWidth,
          devicePitch: deviceBarWidth + deviceGap,
          backingHeight: backing.height,
          barCount,
          bars,
          color: computed.color,
        };
        draw();
      };
      const setAmplitudes = (next: number[]) => {
        amplitudesRef.current = next;
        const state = stateRef.current;
        if (!state) return;
        resampleEnvelopeInto(next, state.bars);
        draw();
      };
      controllerRef.current = { measure, setAmplitudes };
      measure();
      const resizeObserver = new ResizeObserver(() => measure());
      resizeObserver.observe(canvas);
      /** Re-measures and re-arms a one-shot watcher whenever the display's DPR changes. */
      const watchDevicePixelRatio = (): (() => void) => {
        const query = window.matchMedia(
          `(resolution: ${window.devicePixelRatio}dppx)`,
        );
        const onChange = () => {
          measure();
          query.removeEventListener("change", onChange);
          unwatch = watchDevicePixelRatio();
        };
        query.addEventListener("change", onChange);
        return () => query.removeEventListener("change", onChange);
      };
      let unwatch = watchDevicePixelRatio();
      return () => {
        resizeObserver.disconnect();
        unwatch();
        controllerRef.current = null;
      };
    }, []);
    useEffect(() => {
      const controller = controllerRef.current;
      if (!controller) return;
      // The setup effect already paints the initial envelope, so react only to
      // genuine prop changes after mount. A prop change re-runs measure() (not
      // just a repaint) so a consumer that retints the strip via a CSS class on
      // toggle has its new colour picked up, since colour is read only in measure.
      if (!hasMountedRef.current) {
        hasMountedRef.current = true;
        return;
      }
      controller.measure();
    }, [amplitudes]);
    return (
      <canvas
        ref={canvasRef}
        className={[styles.waveform, className].filter(Boolean).join(" ")}
        aria-hidden={true}
      />
    );
  },
);
Waveform.displayName = "Waveform";

export default Waveform;
