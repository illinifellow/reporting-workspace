/**
 * Spinner: a small ring turning while an action runs (a button pressed, a request in flight).
 *
 * Sized by `--spinnerSize` (defaults to one line of text) and coloured by `currentColor`, so it fits
 * inside any button. It carries an accessible label from the consumer and announces itself politely.
 */
import styles from "@/components/spinner/index.module.scss";

/** Props of {@link Spinner}. */
export interface SpinnerProps {
  /** Accessible label, from the consumer's strings. */
  label: string;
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
    role={"status"}
    aria-live={"polite"}
    aria-label={label}
  />
);
