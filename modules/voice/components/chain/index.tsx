/**
 * The steps of the newest phrase under it, live, one row each, drawn by the same step row as the
 * Voice pane's log: while the phrase is being understood a running row says so; then each step
 * with its state mark at the start, and a refused one with its reason and its way out (Retry,
 * Reopen). A phrase nothing was made of shows its row with phrases to try.
 *
 * Impersonal: steps, words and handlers come through props.
 */
import { useRef } from "react";
import { usePresence } from "@/components/presence";
import styles from "@/modules/voice/components/chain/index.module.scss";
import {
  busyStep,
  StepRow,
  type StepRowData,
} from "@/modules/voice/components/steprow";

/** Props of {@link VoiceChain}. */
export interface VoiceChainProps {
  steps: StepRowData[];
  /** The words while the phrase is being understood, `null` otherwise. */
  busy: string | null;
  /** Set when nothing was made of the phrase. */
  missed: { title: string; tryLabel: string; suggestions: string[] } | null;
  /** The list's accessible name. */
  label: string;
  /** Runs a refused step's way out. */
  onAction: (stepId: string) => void;
}

/**
 * @param props - See {@link VoiceChainProps}.
 * @returns The chain, or nothing without steps, a busy row or a miss (once it has faded out).
 */
export const VoiceChain = ({
  steps,
  busy,
  missed,
  label,
  onAction,
}: VoiceChainProps) => {
  const shown = !!(steps.length || busy || missed);
  const { mounted, ref, exitProps } = usePresence<HTMLDivElement>(shown);
  const last = useRef({ steps, busy, missed });
  if (shown) last.current = { steps, busy, missed };
  if (!mounted) return null;
  const {
    steps: shownSteps,
    busy: shownBusy,
    missed: shownMissed,
  } = last.current;
  const rows = shownBusy ? [...shownSteps, busyStep(shownBusy)] : shownSteps;
  return (
    <div ref={ref} className={styles.chain} {...exitProps}>
      {rows.length ? (
        <ol className={styles.steps} aria-label={label}>
          {rows.map((step) => (
            <StepRow key={step.id} step={step} onAction={onAction} />
          ))}
        </ol>
      ) : null}
      {shownMissed ? (
        <p className={styles.missed} role={"status"}>
          <span>{shownMissed.title}</span>
          {shownMissed.suggestions.length ? (
            <span className={styles.try}>
              {shownMissed.tryLabel} {shownMissed.suggestions.join(" · ")}
            </span>
          ) : null}
        </p>
      ) : null}
    </div>
  );
};

export default VoiceChain;
