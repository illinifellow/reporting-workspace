/**
 * The voice log, as in a chat: each phrase is the reader's message (its text, mode and time), and
 * under it one row per step it became — a state mark, the step's glyph and words, its source and
 * duration, and Show, which unfolds the step's details in place. A phrase nothing was made of
 * carries a row saying so, with phrases to try. A question of the system closes the log with its
 * choices as chips. Rows arrive with a short rise, a refused one shakes once.
 *
 * Impersonal: entries, words and handlers come through props; the log knows nothing of commands.
 */
import type { ComponentType, SVGProps } from "react";
import {
  LuBan,
  LuCheck,
  LuCircleDashed,
  LuListChecks,
  LuLoaderCircle,
  LuSparkles,
  LuX,
} from "react-icons/lu";
import { Presence } from "@/components/presence";
import styles from "@/modules/voice/components/log/index.module.scss";

/** A step's state. */
export type LogStepState =
  "pending" | "running" | "done" | "failed" | "cancelled";

/** One step row. */
export interface LogStep {
  id: string;
  /** The step's words. */
  label: string;
  state: LogStepState;
  /** The state in words (for assistive technology and the title). */
  stateLabel: string;
  /** The step's glyph. */
  Icon?: ComponentType<SVGProps<SVGSVGElement>>;
  /** Source and duration, as quiet words ("instant", "0.3 s"). */
  facts: string[];
  /** Whether the details are unfolded. */
  expanded: boolean;
  /** The details: label and value per line. */
  details: { label: string; value: string }[];
  /** Why a refused step did not run, shown under its words; `null` otherwise. */
  reason: string | null;
}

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
  onToggle: (stepId: string) => void;
  onAnswer: (choice: number) => void;
}

/** The state marks. */
const STATE_ICONS: Record<
  LogStepState,
  ComponentType<SVGProps<SVGSVGElement>>
> = {
  pending: LuCircleDashed,
  running: LuLoaderCircle,
  done: LuCheck,
  failed: LuX,
  cancelled: LuBan,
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
  onToggle,
  onAnswer,
}: VoiceLogProps) => (
  <ol className={styles.log}>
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
          <div className={styles.step} data-state={"done"}>
            <div className={styles.stepRow}>
              <LuCheck
                className={styles.stateIcon}
                aria-label={entry.summary.label}
                role={"img"}
              />
              <LuListChecks className={styles.stepIcon} aria-hidden={"true"} />
              <span className={`${styles.label} wrap`}>
                {entry.summary.label}
              </span>
              {entry.summary.facts.map((fact) => (
                <span key={fact} className={`${styles.fact} mono`}>
                  {fact}
                </span>
              ))}
              <button
                type={"button"}
                className={styles.toggle}
                aria-expanded={entry.summary.expanded}
                onClick={() => onToggle(entry.id)}
              >
                {entry.summary.expanded ? hideLabel : showLabel}
              </button>
            </div>
          </div>
        ) : null}
        {/* The steps unfold under a folded summary and fold back before they unmount. */}
        <Presence<HTMLOListElement>
          open={
            !!entry.steps.length && (!entry.summary || entry.summary.expanded)
          }
        >
          {({ ref, exitProps }) => (
            <ol ref={ref} className={styles.steps} {...exitProps}>
              {entry.steps.map((step) => {
                const StateIcon = STATE_ICONS[step.state];
                const StepIcon = step.Icon;
                return (
                  <li
                    key={step.id}
                    className={styles.step}
                    data-state={step.state}
                    data-expanded={step.expanded || undefined}
                  >
                    <div className={styles.stepRow}>
                      <StateIcon
                        className={styles.stateIcon}
                        aria-label={step.stateLabel}
                        role={"img"}
                      />
                      {StepIcon ? (
                        <StepIcon
                          className={styles.stepIcon}
                          aria-hidden={"true"}
                        />
                      ) : (
                        <span className={styles.stepIcon} />
                      )}
                      <span className={`${styles.label} wrap`}>
                        {step.label}
                      </span>
                      {step.facts.map((fact) => (
                        <span key={fact} className={`${styles.fact} mono`}>
                          {fact}
                        </span>
                      ))}
                      <button
                        type={"button"}
                        className={styles.toggle}
                        aria-expanded={step.expanded}
                        onClick={() => onToggle(step.id)}
                      >
                        {step.expanded ? hideLabel : showLabel}
                      </button>
                    </div>
                    {step.reason ? (
                      <p className={`${styles.reason} wrap`}>{step.reason}</p>
                    ) : null}
                    <Presence<HTMLDListElement> open={step.expanded}>
                      {({ ref, exitProps }) => (
                        <dl ref={ref} className={styles.details} {...exitProps}>
                          {step.details.map((detail) => (
                            <div key={detail.label} className={styles.detail}>
                              <dt>{detail.label}</dt>
                              <dd className={"wrap"}>{detail.value}</dd>
                            </div>
                          ))}
                        </dl>
                      )}
                    </Presence>
                  </li>
                );
              })}
            </ol>
          )}
        </Presence>
      </li>
    ))}
    {busy ? (
      <li className={styles.busy}>
        <LuLoaderCircle className={styles.stateIcon} aria-hidden={"true"} />
        <span>{busy}</span>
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
