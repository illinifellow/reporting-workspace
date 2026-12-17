/**
 * Spinner: a small ring turning while an action runs (a button pressed, a request in flight).
 *
 * Sized by `--spinnerSize` (defaults to one line of text) and coloured by `currentColor`, so it fits
 * inside any button. With a label from the consumer it announces itself politely; without one it is
 * decorative (a busy button announces itself through `aria-busy`).
 */
import styles from "@/components/spinner/index.module.scss";

/** Props of {@link Spinner}. */
export interface SpinnerProps {
  /** Accessible label, from the consumer's strings; absent = decorative. */
  label?: string;
  /** Extra class from the consumer. */
  className?: string;
}

/**
 * @param props - {@link SpinnerProps}.
 * @returns The spinner.
 */
export const Spinner = ({ label, className }: SpinnerProps) => (
  <span
    className={[styles.spinner, className].filter(Boolean).join(" ")}
    {...(label
      ? { role: "status", "aria-live": "polite", "aria-label": label }
      : { "aria-hidden": true })}
  />
);
