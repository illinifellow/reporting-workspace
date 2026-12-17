/**
 * The composer: what voice hears right now, read-only — the live phrase (or a prompt), a level
 * waveform, the mode as quiet text, the microphone button and the push-to-talk hint with an
 * optional quiet control at its end.
 *
 * Impersonal: every word, the microphone's handlers and the frame source come through props. The
 * waveform and the glow move with the voice without a React render (see `useMeter`); the box keeps
 * its size whatever the state, so listening never moves the layout.
 */
import {
  useRef,
  type KeyboardEvent,
  type PointerEvent,
  type ReactNode,
} from "react";
import { LuMic } from "react-icons/lu";
import Waveform, { type WaveformHandle } from "@/components/waveform";
import styles from "@/modules/voice/components/composer/index.module.scss";
import {
  useMeterStyle,
  useMeterWaveform,
  type MeterSubscribe,
} from "@/modules/voice/useMeter";

/** The waveform's resting envelope. */
const SILENCE = [0];

/** Props of {@link Composer}. */
export interface ComposerProps {
  /** The live phrase, or the prompt when nothing is being said. */
  text: string;
  /** Whether `text` is the prompt (drawn quiet, without the caret). */
  prompt: boolean;
  /** The mode, as a status word. */
  mode: string;
  /** The push-to-talk hint under the row. */
  hint: string;
  /** A quiet control at the right end of the hint line. */
  hintAction?: ReactNode;
  /** Whether the microphone listens. */
  listening: boolean;
  /** The microphone button's accessible name. */
  micLabel: string;
  /** The microphone button's press handlers (click toggles, hold listens while held). */
  micHandlers: {
    onPointerDown: (event: PointerEvent<HTMLButtonElement>) => void;
    onPointerUp: () => void;
    onKeyDown: (event: KeyboardEvent<HTMLButtonElement>) => void;
  };
  /** The frame source of the waveform and the glow. */
  subscribeMeter: MeterSubscribe;
  /**
   * Whether the last phrase came to nothing or a step was refused: the box shakes once and its
   * glow takes the danger tint while it is set.
   */
  cue: boolean;
  /** Shown under the text: the chain of the phrase's steps. */
  children?: ReactNode;
  className?: string;
}

/**
 * @param props - {@link ComposerProps}.
 * @returns The composer.
 */
export const Composer = ({
  text,
  prompt,
  mode,
  hint,
  hintAction,
  listening,
  micLabel,
  micHandlers,
  subscribeMeter,
  cue,
  children,
  className,
}: ComposerProps) => {
  const root = useRef<HTMLDivElement>(null);
  const waveform = useRef<WaveformHandle>(null);
  useMeterWaveform(waveform, subscribeMeter);
  useMeterStyle(root, subscribeMeter);
  return (
    <div
      ref={root}
      className={[styles.composer, className].filter(Boolean).join(" ")}
      data-listening={listening || undefined}
      data-cue={cue || undefined}
    >
      <p
        className={`${styles.text} wrap`}
        data-prompt={prompt || undefined}
        aria-live={"polite"}
      >
        {prompt
          ? text
          : // Words arrive one by one as they are recognised; a word already shown keeps its key.
            text.split(/(\s+)/).map((word, index) =>
              /^\s+$/.test(word) ? (
                word
              ) : (
                <span key={index} className={styles.word}>
                  {word}
                </span>
              ),
            )}
      </p>
      {children}
      <div className={styles.row}>
        <Waveform
          ref={waveform}
          amplitudes={SILENCE}
          className={styles.waveform}
        />
        <span className={`${styles.mode} mono`}>{mode}</span>
        <button
          type={"button"}
          className={styles.mic}
          aria-label={micLabel}
          aria-pressed={listening}
          data-hint={micLabel}
          {...micHandlers}
        >
          <LuMic aria-hidden={"true"} />
        </button>
      </div>
      <div className={styles.foot}>
        <p className={styles.hint}>{hint}</p>
        {hintAction}
      </div>
    </div>
  );
};

export default Composer;
