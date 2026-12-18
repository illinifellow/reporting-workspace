/**
 * One step of a phrase, as one row: the state mark at the start (waiting, running, done, refused,
 * cancelled), the step's glyph and words, its source and time as quiet meta, a small button for the
 * way out of a refusal (Retry, Reopen) and, when details exist, Show. A refused step says why in a
 * line under its words; Show unfolds the details in place. The Voice pane's log and the floating
 * composer draw their steps with this row, so both read the same.
 *
 * Impersonal: words, marks, glyphs and handlers come through props.
 */
import type { ComponentType, SVGProps } from "react";
import {
  LuBan,
  LuCheck,
  LuCircleDashed,
  LuLoaderCircle,
  LuX,
} from "react-icons/lu";
import Button, { MINI } from "@/components/button";
import Copy2Clipboard from "@/components/copy2clipboard";
import { writeTextToClipboard } from "@/modules/clipboard";
import { Presence } from "@/components/presence";
import styles from "@/modules/voice/components/steprow/index.module.scss";

/** A step's state. */
export type StepState = "pending" | "running" | "done" | "failed" | "cancelled";

/** One step row. */
export interface StepRowData {
  id: string;
  /** The step's words. */
  label: string;
  state: StepState;
  /** The state in words (the mark's accessible name). */
  stateLabel: string;
  /** The step's glyph. */
  Icon?: ComponentType<SVGProps<SVGSVGElement>>;
  /** Source and time, as quiet meta ("AI", "1.4 s"). */
  facts: string[];
  /** Whether the details are unfolded. */
  expanded: boolean;
  /** The details: label and value per line. */
  /** Detail rows; `mono` draws the value in the mono face (arguments, times). */
  details: { label: string; value: string; mono?: boolean }[];
  /** Why a refused step did not run, in plain words under its words; `null` otherwise. */
  reason: string | null;
  /** The way out of a refusal (its button's words), `null` when none helps. */
  action: string | null;
}

/** Props of {@link StepRow}. */
export interface StepRowProps {
  step: StepRowData;
  /** Words of the details toggle; absent, the row has no Show (the floating composer). */
  showLabel?: string;
  hideLabel?: string;
  onToggle?: (stepId: string) => void;
  /** Runs the step's way out ({@link StepRowData.action}). */
  onAction: (stepId: string) => void;
  /** Accessible name of a detail row's copy button, with `{label}` for the row's label. */
  copyLabel?: string;
}

/** The state marks. */
export const STATE_ICONS: Record<
  StepState,
  ComponentType<SVGProps<SVGSVGElement>>
> = {
  pending: LuCircleDashed,
  running: LuLoaderCircle,
  done: LuCheck,
  failed: LuX,
  cancelled: LuBan,
};

/**
 * The row of a phrase still being understood: a running step in the busy words.
 *
 * @param label - The busy words.
 * @returns The row's data.
 */
export const busyStep = (label: string): StepRowData => ({
  id: "busy",
  label,
  state: "running",
  stateLabel: label,
  facts: [],
  expanded: false,
  details: [],
  reason: null,
  action: null,
});

/**
 * @param props - {@link StepRowProps}.
 * @returns The row.
 */
export const StepRow = ({
  step,
  showLabel,
  hideLabel,
  onToggle,
  onAction,
  copyLabel = "{label}",
}: StepRowProps) => {
  const StateIcon = STATE_ICONS[step.state];
  const StepIcon = step.Icon;
  const toggle = onToggle && showLabel && hideLabel;
  return (
    <li
      className={styles.step}
      data-state={step.state}
      data-expanded={(toggle && step.expanded) || undefined}
    >
      <div className={styles.row}>
        <StateIcon
          className={styles.stateIcon}
          aria-label={step.stateLabel}
          role={"img"}
        />
        {StepIcon ? (
          <StepIcon className={styles.stepIcon} aria-hidden={"true"} />
        ) : (
          <span className={styles.stepIcon} />
        )}
        <span className={`${styles.label} wrap`}>{step.label}</span>
        {step.facts.length ? (
          <span className={`${styles.facts} mono`}>
            {step.facts.map((fact) => (
              <span key={fact}>{fact}</span>
            ))}
          </span>
        ) : null}
        {step.action ? (
          <Button
            variant={"secondary"}
            size={MINI}
            className={styles.button}
            onClick={() => onAction(step.id)}
          >
            {step.action}
          </Button>
        ) : null}
        {toggle ? (
          <Button
            variant={"ghost"}
            size={MINI}
            className={styles.button}
            aria-expanded={step.expanded}
            onClick={() => onToggle(step.id)}
          >
            {step.expanded ? hideLabel : showLabel}
          </Button>
        ) : null}
      </div>
      {step.reason ? (
        <p className={`${styles.reason} wrap`}>{step.reason}</p>
      ) : null}
      {toggle ? (
        <Presence<HTMLDListElement> open={step.expanded}>
          {({ ref, exitProps }) => (
            <dl ref={ref} className={styles.details} {...exitProps}>
              {step.details.map((detail) => (
                <div key={detail.label} className={styles.detail}>
                  <dt>{detail.label}</dt>
                  <dd className={detail.mono ? styles.mono : "wrap"}>
                    {detail.value}
                  </dd>
                  <Copy2Clipboard
                    text={""}
                    full={detail.value}
                    className={styles.copy}
                    copyAriaLabel={copyLabel.replace("{label}", detail.label)}
                    writeToClipboard={writeTextToClipboard}
                  />
                </div>
              ))}
            </dl>
          )}
        </Presence>
      ) : null}
    </li>
  );
};

export default StepRow;
