/**
 * Hooks that draw the loudness meter without React renders: a waveform fed frame by frame, and an
 * element whose CSS custom properties follow the voice (`--meterLevel`, `--meterLow`,
 * `--meterMid`, `--meterHigh`, each 0..1), which the glows read.
 */
import { useEffect, type RefObject } from "react";
import type { WaveformHandle } from "@/components/waveform";
import type { MeterListener } from "@/modules/voice/audio/meter";

/** Subscribes a drawing to a frame source; returns the unsubscribe function. */
export type MeterSubscribe = (listener: MeterListener) => () => void;

/**
 * Feeds a waveform with every frame.
 *
 * @param waveform - The waveform's handle.
 * @param subscribe - The frame source.
 */
export const useMeterWaveform = (
  waveform: RefObject<WaveformHandle | null>,
  subscribe: MeterSubscribe,
): void => {
  useEffect(
    () => subscribe((levels) => waveform.current?.setAmplitudes(levels)),
    [waveform, subscribe],
  );
};

/**
 * Writes every frame's bands into an element's custom properties.
 *
 * @param element - The element.
 * @param subscribe - The frame source.
 */
export const useMeterStyle = (
  element: RefObject<HTMLElement | null>,
  subscribe: MeterSubscribe,
): void => {
  useEffect(
    () =>
      subscribe((_levels, bands) => {
        const style = element.current?.style;
        if (!style) return;
        style.setProperty("--meterLevel", bands.level.toFixed(3));
        style.setProperty("--meterLow", bands.low.toFixed(3));
        style.setProperty("--meterMid", bands.mid.toFixed(3));
        style.setProperty("--meterHigh", bands.high.toFixed(3));
      }),
    [element, subscribe],
  );
};
