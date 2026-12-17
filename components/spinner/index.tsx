/**
 * Spinner: a small ring turning while an action runs (a button pressed, a request in flight).
 *
 * Sized by `--spinnerSize` (defaults to one line of text) and coloured by `currentColor`, so it fits
 * inside any button. With a label from the consumer it announces itself politely; without one it is
 * decorative (a busy button announces itself through `aria-busy`).
 *
 * It fades in when it appears; given `shown`, it also fades out before it unmounts (`usePresence`),
 * so a caller that toggles it passes `shown` instead of rendering it conditionally.
 */
import { usePresence } from "@/components/presence";
import styles from "@/components/spinner/index.module.scss";

/** Props of {@link Spinner}. */
export interface SpinnerProps {
  /** Accessible label, from the consumer's strings; absent = decorative. */
  label?: string;
  /** Extra class from the consumer. */
  className?: string;
  /** Whether it shows; false fades it out, then it unmounts. Default true. */
  shown?: boolean;
}

/**
 * @param props - {@link SpinnerProps}.
 * @returns The spinner while shown or leaving, nothing once it has left.
 */
export const Spinner = ({ label, className, shown = true }: SpinnerProps) => {
  const { mounted, ref, exitProps } = usePresence<HTMLSpanElement>(shown);
  return mounted ? (
    <span
      ref={ref}
      className={[styles.spinner, className].filter(Boolean).join(" ")}
      {...exitProps}
      {...(label && shown
        ? { role: "status", "aria-live": "polite", "aria-label": label }
        : { "aria-hidden": true })}
    />
  ) : null;
};
