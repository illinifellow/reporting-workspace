/**
 * The voice log, as in a chat: each phrase is the reader's message (its text, mode and time), and
 * under it one row per step it became — a state mark, the step's glyph and words, its source and
 * duration, and Show, which unfolds the step's details in place. A phrase nothing was made of
 * carries a row saying so, with phrases to try. A question of the system closes the log with its
 * choices as chips. Rows arrive with a short rise, a refused one shakes once.
 *
 * Impersonal: entries, words and handlers come through props; the log knows nothing of commands.
 */
import type { KeyboardEvent } from "react";
import { LuListChecks, LuSparkles, LuX } from "react-icons/lu";
import { Presence } from "@/components/presence";
import styles from "@/modules/voice/components/log/index.module.scss";
import {
  busyStep,
  StepRow,
  type StepRowData,
  type StepState,
} from "@/modules/voice/components/steprow";

/** A step's state. */
export type LogStepState = StepState;

/** One step row (the shared step row's data). */
export type LogStep = StepRowData;

/** One phrase with its steps. */
export interface LogEntry {
  id: string;
  text: string;
  /** Mode and time, as quiet words. */
  meta: string[];
  steps: LogStep[];
  /**
   * A phrase whose steps all ran folds them into one row ("6 steps done in 1.9 s"), unfolded by
   * Show; `null` while a step waits or runs, or with one step.
   */
  summary: { label: string; facts: string[]; expanded: boolean } | null;
  /** Set when nothing was made of the phrase: the row's words and phrases to try instead. */
  notUnderstood: {
    title: string;
    tryLabel: string;
    suggestions: string[];
  } | null;
}

/** Props of {@link VoiceLog}. */
export interface VoiceLogProps {
  entries: LogEntry[];
  /** The waiting question with its heading, time and hint, or `null`. */
  question: {
    title: string;
    time: string;
    text: string;
    choices: string[];
    hint: string;
  } | null;
  /** A quiet line while a phrase is being understood, or `null`. */
  busy: string | null;
  /** Words of the details toggle. */
  showLabel: string;
  hideLabel: string;
  /** Accessible name of a detail row's copy button, with `{label}`. */
  copyLabel: string;
  onToggle: (stepId: string) => void;
  /** Runs a refused step's way out (Retry, Reopen). */
  onAction: (stepId: string) => void;
  onAnswer: (choice: number) => void;
}

/**
 * Mod+A inside the log selects the log's text only.
 *
 * @param event - The key press on the log.
 */
const selectAllInside = (event: KeyboardEvent<HTMLOListElement>) => {
  if (event.key.toLowerCase() !== "a" || !(event.metaKey || event.ctrlKey))
    return;
  event.preventDefault();
  const selection = window.getSelection();
  selection?.selectAllChildren(event.currentTarget);
};

/**
 * @param props - {@link VoiceLogProps}.
 * @returns The log.
 */
export const VoiceLog = ({
  entries,
  question,
  busy,
  showLabel,
  hideLabel,
  copyLabel,
  onToggle,
  onAction,
  onAnswer,
}: VoiceLogProps) => (
  <ol
    className={`${styles.log} selectable`}
    // Focusable by a click, so Mod+A selects the log's text and not the page.
    tabIndex={-1}
    onKeyDown={selectAllInside}
  >
    {entries.map((entry) => (
      <li key={entry.id} className={styles.entry}>
        <div className={styles.said}>
          <p className={`${styles.text} wrap`}>{entry.text}</p>
          <p className={`${styles.meta} mono`}>
            {entry.meta.map((fact) => (
              <span key={fact}>{fact}</span>
            ))}
          </p>
        </div>
        {entry.notUnderstood ? (
          <div className={styles.missed} role={"status"}>
            <LuX className={styles.stateIcon} aria-hidden={"true"} />
            <div className={styles.missedText}>
              <p>{entry.notUnderstood.title}</p>
              {entry.notUnderstood.suggestions.length ? (
                <p className={styles.suggestions}>
                  <span>{entry.notUnderstood.tryLabel}</span>
                  {entry.notUnderstood.suggestions.map((phrase) => (
                    <span key={phrase} className={styles.suggestion}>
                      {phrase}
                    </span>
                  ))}
                </p>
              ) : null}
            </div>
          </div>
        ) : null}
        {entry.summary ? (
          <ol className={styles.steps}>
            <StepRow
              step={{
                id: entry.id,
                label: entry.summary.label,
                state: "done",
                stateLabel: entry.summary.label,
                Icon: LuListChecks,
                facts: entry.summary.facts,
                expanded: entry.summary.expanded,
                details: [],
                reason: null,
                action: null,
              }}
              showLabel={showLabel}
              copyLabel={copyLabel}
              hideLabel={hideLabel}
              onToggle={onToggle}
              onAction={onAction}
            />
          </ol>
        ) : null}
        {/* The steps unfold under a folded summary and fold back before they unmount. */}
        <Presence<HTMLOListElement>
          open={
            !!entry.steps.length && (!entry.summary || entry.summary.expanded)
          }
        >
          {({ ref, exitProps }) => (
            <ol ref={ref} className={styles.steps} {...exitProps}>
              {entry.steps.map((step) => (
                <StepRow
                  key={step.id}
                  step={step}
                  showLabel={showLabel}
                  copyLabel={copyLabel}
                  hideLabel={hideLabel}
                  onToggle={onToggle}
                  onAction={onAction}
                />
              ))}
            </ol>
          )}
        </Presence>
      </li>
    ))}
    {busy ? (
      <li className={styles.entry}>
        <ol className={styles.steps}>
          <StepRow step={busyStep(busy)} onAction={onAction} />
        </ol>
      </li>
    ) : null}
    {question ? (
      <li className={styles.question}>
        <p className={styles.questionHead}>
          <LuSparkles className={styles.stepIcon} aria-hidden={"true"} />
          <span>{question.title}</span>
          <span className={`${styles.fact} mono`}>{question.time}</span>
        </p>
        <p className={`${styles.text} wrap`}>{question.text}</p>
        <div className={styles.choices}>
          {question.choices.map((choice, index) => (
            <button
              key={choice}
              type={"button"}
              className={`${styles.choice} mono`}
              onClick={() => onAnswer(index)}
            >
              {choice}
            </button>
          ))}
        </div>
        <p className={styles.hint}>{question.hint}</p>
      </li>
    ) : null}
  </ol>
);

export default VoiceLog;
