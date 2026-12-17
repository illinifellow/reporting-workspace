/**
 * Status mark: a small dot telling the state of whatever it sits on, and a ring turning around it
 * while work runs.
 *
 * Always mounted and drawn by CSS alone from `data-state`: the dot grows in and shrinks out, changes
 * colour smoothly, breathes while something waits, and the ring fades and scales in and
 * out. Positioned and sized by the consumer (`className`, `--statusMarkSize`); it takes no layout
 * space of its own. Decorative: the consumer describes the state in words.
 */
import { Spinner } from "@/components/spinner";
import styles from "@/components/statusmark/index.module.scss";

/**
 * The state a mark shows: `none` no mark, `ok` all is well (still, positive colour), `pending`
 * something waits (breathing accent), `busy` work in flight (accent dot inside the turning ring),
 * `error` something was refused (danger colour), `offline` the connection is gone (warning colour).
 */
export type StatusMarkState =
  "none" | "ok" | "pending" | "busy" | "error" | "offline";

/** Props of {@link StatusMark}. */
export interface StatusMarkProps {
  /** The state to show; `none` hides the mark. */
  state: StatusMarkState;
  /** Extra class from the consumer, for position and `--statusMarkSize`. */
  className?: string;
}

/**
 * @param props - {@link StatusMarkProps}.
 * @returns The mark.
 */
export const StatusMark = ({ state, className }: StatusMarkProps) => (
  <span
    className={[styles.statusmark, className].filter(Boolean).join(" ")}
    data-state={state}
    aria-hidden={"true"}
  >
    <span className={styles.dot} />
    <span className={styles.ring}>
      <Spinner className={styles.spinner} />
    </span>
  </span>
);
