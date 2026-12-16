/**
 * Voice in the status bar: the segment at its left edge (listening, a small waveform and the time
 * listened; or how many steps voice did in this session) and the glow behind the whole bar while
 * listening — a blurred, uneven violet gradient whose spots swell with the voice's loudness and its
 * low, middle and high bands.
 *
 * The segment opens the Voice pane on a click (`voice.panel.toggle`, the same command as the side
 * bar and the shortcut).
 */
import { useCallback, useEffect, useRef, useState } from "react";
import Waveform, { type WaveformHandle } from "@/components/waveform";
import { commandActions } from "@/modules/command/reducer";
import { formatUiString, useStrings } from "@/modules/i18n";
import { meter } from "@/modules/voice/audio/meter";
import styles from "@/modules/voice/components/status/index.module.scss";
import {
  selectDoneStepCount,
  selectListeningSince,
  selectVoiceListen,
} from "@/modules/voice/selectors";
import { resolveVoiceStrings } from "@/modules/voice/strings";
import { useMeterStyle, useMeterWaveform } from "@/modules/voice/useMeter";
import { useAppDispatch, useAppSelector } from "@/store/hooks";

/** The waveform's resting envelope. */
const SILENCE = [0];

/**
 * Minutes and seconds since a moment.
 *
 * @param since - Epoch ms.
 * @param now - Epoch ms.
 * @returns "0:07", "12:40".
 */
export const elapsed = (since: number, now: number): string => {
  const seconds = Math.max(0, Math.floor((now - since) / 1000));
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
};

/** @returns The listening segment, the session's step count, or nothing. */
export const VoiceStatus = () => {
  const dispatch = useAppDispatch();
  const strings = useStrings(resolveVoiceStrings);
  const listen = useAppSelector(selectVoiceListen);
  const since = useAppSelector(selectListeningSince);
  const done = useAppSelector(selectDoneStepCount);
  const waveform = useRef<WaveformHandle>(null);
  const subscribe = useCallback(meter.subscribe, []);
  const [now, setNow] = useState(() => Date.now());
  useMeterWaveform(waveform, subscribe);
  useEffect(() => {
    if (listen !== "listening") return;
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [listen]);
  const listening = listen === "listening" && since !== null;
  if (!listening && !done) return null;
  return (
    <button
      type={"button"}
      className={styles.status}
      data-listening={listening || undefined}
      onClick={() =>
        dispatch(
          commandActions.INVOKE({
            id: "voice.panel.toggle",
            source: "pointer",
          }),
        )
      }
    >
      <span className={styles.dot} aria-hidden={"true"} />
      {listening ? (
        <>
          <span>{strings.status.listening}</span>
          <Waveform
            ref={waveform}
            amplitudes={SILENCE}
            className={styles.waveform}
          />
          <span className={"mono"}>{elapsed(since, now)}</span>
        </>
      ) : (
        <span className={"truncate"}>
          {formatUiString(strings.status.steps, { count: done })}
        </span>
      )}
    </button>
  );
};

/** @returns The glow behind the status bar while listening, or nothing. */
export const VoiceGlow = () => {
  const listen = useAppSelector(selectVoiceListen);
  const root = useRef<HTMLDivElement>(null);
  const subscribe = useCallback(meter.subscribe, []);
  useMeterStyle(root, subscribe);
  return (
    <div
      ref={root}
      className={styles.glow}
      data-on={listen === "listening" || undefined}
      aria-hidden={"true"}
    />
  );
};
