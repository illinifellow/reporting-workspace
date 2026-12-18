/**
 * The composer: what voice hears right now, read-only — the live phrase (or a prompt), a level
 * mode switch, the microphone button and the push-to-talk hint with an
 * optional quiet control at its end.
 *
 * Impersonal: every word, the microphone's handlers and the frame source come through props. The
 * glow moves with the voice without a React render (see `useMeter`); the box keeps
 * its size whatever the state, so listening never moves the layout.
 */
import { LuLoaderCircle, LuX } from "react-icons/lu";
import {
  useRef,
  type KeyboardEvent,
  type PointerEvent,
  type ReactNode,
} from "react";
import { LuMic } from "react-icons/lu";
import styles from "@/modules/voice/components/composer/index.module.scss";
import { useMeterStyle, type MeterSubscribe } from "@/modules/voice/useMeter";

/** Props of {@link Composer}. */
/** The live state line: its words and its tone (the glyph and colour before them). */
export interface ComposerState {
  text: string;
  tone: "running" | "failed";
}

/** The glyph of each tone. */
const STATE_GLYPHS = {
  running: LuLoaderCircle,
  failed: LuX,
} as const;

export interface ComposerProps {
  /** The live phrase, or the prompt when nothing is being said. */
  text: string;
  /** Whether `text` is the prompt (drawn quiet, without the caret). */
  prompt: boolean;
  /**
   * The mode switch: its options (key → label), the chosen key, the hover hint naming how else to
   * switch, and what a press does.
   */
  mode: {
    options: Record<string, { label: string }>;
    value: string;
    hint: string;
    onChange: (mode: string) => void;
  };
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
  /** The frame source of the glow. */
  subscribeMeter: MeterSubscribe;
  /**
   * Whether the last phrase came to nothing or a step was refused: the box shakes once and its
   * glow takes the danger tint while it is set.
   */
  cue: boolean;
  /**
   * The live state under the text that no step row shows yet (working out what was said, or why
   * nothing was made of the phrase); `null` once step rows carry it or when nothing happens.
   */
  state?: ComposerState | null;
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
  state = null,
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
      {/* Always drawn, one line high, so a state coming or going never moves the layout. */}
      <p className={styles.state} role={"status"}>
        {state
          ? (() => {
              const Glyph = STATE_GLYPHS[state.tone];
              return (
                <span
                  key={state.text}
                  className={styles.stateText}
                  data-tone={state.tone}
                >
                  <Glyph className={styles.stateGlyph} aria-hidden={"true"} />
                  {state.text}
                </span>
              );
            })()
          : null}
      </p>
      {children}
      <div className={styles.row}>
        <span className={`${styles.mode} mono`} role={"radiogroup"}>
          {Object.entries(mode.options).map(([key, option]) => (
            <button
              key={key}
              type={"button"}
              role={"radio"}
              aria-checked={key === mode.value}
              className={styles.modeOption}
              data-hint={mode.hint}
              onClick={() => key !== mode.value && mode.onChange(key)}
            >
              {option.label}
            </button>
          ))}
        </span>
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
