/**
 * The loudness meter's frame channel: the microphone's spectrum, sixty times a second, from the
 * listening saga to whatever draws it (the composer's waveform, the status-bar glow, the floating
 * transcript, the Settings microphone test).
 *
 * Frames never pass through the store: the store holds the listening state, not pixels. A drawing
 * component subscribes on mount and unsubscribes on unmount; the saga pushes each frame to every
 * subscriber. {@link meterBands} reduces a frame to the overall level and three bands, which the
 * glow writes into CSS custom properties.
 */
import { VOICE_CONFIG } from "@/modules/voice/config";

/** A frame reduced for the glow: overall level and three bands, each 0..1. */
export interface MeterBands {
  level: number;
  low: number;
  mid: number;
  high: number;
}

/** A drawing subscriber: the per-bin levels (0..1) and the bands of one frame. */
export type MeterListener = (levels: number[], bands: MeterBands) => void;

/** Silence: what subscribers get when listening stops. */
export const SILENT_BANDS: MeterBands = { level: 0, low: 0, mid: 0, high: 0 };

/**
 * Mean of a run of bins.
 *
 * @param levels - Per-bin levels.
 * @param from - First bin.
 * @param to - Bin after the last.
 * @returns The mean, 0 for an empty run.
 */
const meanOf = (
  levels: readonly number[],
  from: number,
  to: number,
): number => {
  if (to <= from) return 0;
  let sum = 0;
  for (let bin = from; bin < to; bin += 1) sum += levels[bin];
  return sum / (to - from);
};

/**
 * Reduces a frame to its overall level and three bands.
 *
 * @param levels - Per-bin levels, 0..1.
 * @param bounds - Bin fractions ending the low, mid and high bands (`config.yaml` → `meter.bands`).
 * @returns The bands, each 0..1; all 0 for an empty frame.
 */
export const meterBands = (
  levels: readonly number[],
  bounds: readonly [number, number, number] = VOICE_CONFIG.meter.bands,
): MeterBands => {
  const count = levels.length;
  if (!count) return SILENT_BANDS;
  const [lowEnd, midEnd, highEnd] = bounds.map((bound) =>
    Math.max(1, Math.round(bound * count)),
  );
  return {
    level: meanOf(levels, 0, highEnd),
    low: meanOf(levels, 0, lowEnd),
    mid: meanOf(levels, lowEnd, midEnd),
    high: meanOf(levels, midEnd, highEnd),
  };
};

const listeners = new Set<MeterListener>();

/** The frame channel. */
export const meter = {
  /**
   * Subscribes a drawing.
   *
   * @param listener - Called with each frame.
   * @returns The unsubscribe function.
   */
  subscribe: (listener: MeterListener): (() => void) => {
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  },
  /**
   * Sends one frame to every subscriber.
   *
   * @param levels - Per-bin levels, 0..1.
   */
  push: (levels: number[]): void => {
    if (!listeners.size) return;
    const bands = meterBands(levels);
    for (const listener of listeners) listener(levels, bands);
  },
  /** Sends silence (listening stopped): one silent bin. */
  silence: (): void => {
    for (const listener of listeners) listener([0], SILENT_BANDS);
  },
};
