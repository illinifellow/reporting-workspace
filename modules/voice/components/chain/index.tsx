/**
 * The chain of one phrase's steps, in a line: `→ Open next case ✓ → Show axial T2 ⟳ → Slice 12 ·`.
 * Each step carries its state mark (waiting, running, done, refused with the reason as its title);
 * steps arrive one by one, and a phrase nothing was made of shows its row with phrases to try.
 *
 * Impersonal: steps, words and marks come through props.
 */
import type { ComponentType, SVGProps } from "react";
import {
  LuBan,
  LuCheck,
  LuCircleDashed,
  LuLoaderCircle,
  LuX,
} from "react-icons/lu";
import styles from "@/modules/voice/components/chain/index.module.scss";

/** A step's state. */
export type ChainState =
  "pending" | "running" | "done" | "failed" | "cancelled";

/** One step of the chain. */
export interface ChainStep {
  id: string;
  label: string;
  state: ChainState;
  /** The state, or the refusal's reason, in words (the mark's title). */
  hint: string;
}

/** Props of {@link VoiceChain}. */
export interface VoiceChainProps {
  steps: ChainStep[];
  /** Set when nothing was made of the phrase. */
  missed: { title: string; tryLabel: string; suggestions: string[] } | null;
  /** The list's accessible name. */
  label: string;
}

/** The marks of the states. */
const MARKS: Record<ChainState, ComponentType<SVGProps<SVGSVGElement>>> = {
  pending: LuCircleDashed,
  running: LuLoaderCircle,
  done: LuCheck,
  failed: LuX,
  cancelled: LuBan,
};

/**
 * @param props - See {@link VoiceChainProps}.
 * @returns The chain, or nothing without steps and without a miss.
 */
export const VoiceChain = ({ steps, missed, label }: VoiceChainProps) =>
  steps.length || missed ? (
    <div className={styles.chain}>
      {steps.length ? (
        <ol className={styles.steps} aria-label={label}>
          {steps.map((step) => {
            const Mark = MARKS[step.state];
            return (
              <li
                key={step.id}
                className={styles.step}
                data-state={step.state}
                title={step.hint}
              >
                <span className={styles.label}>{step.label}</span>
                <Mark className={styles.mark} aria-label={step.hint} />
              </li>
            );
          })}
        </ol>
      ) : null}
      {missed ? (
        <p className={styles.missed} role={"status"}>
          <span>{missed.title}</span>
          {missed.suggestions.length ? (
            <span className={styles.try}>
              {missed.tryLabel} {missed.suggestions.join(" · ")}
            </span>
          ) : null}
        </p>
      ) : null}
    </div>
  ) : null;

export default VoiceChain;
