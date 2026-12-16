/**
 * The one marker of a missing value (a value that does not apply or is not known yet), so every
 * absent value in a table, card or panel reads the same: a dimmed dash drawn by CSS from the
 * `--missingMark` token. It carries no text of its own; `label` names it for screen readers.
 */
import classnames from "classnames";
import styles from "@/components/na/index.module.scss";

/** Props of {@link NotAvailable}. */
export interface NotAvailableProps {
  /** What a screen reader says for the marker ("not available", "none"). */
  label: string;
  className?: string;
}

/**
 * @param props - {@link NotAvailableProps}.
 * @returns The marker.
 */
export const NotAvailable = ({ label, className }: NotAvailableProps) => (
  <span
    className={classnames(styles.na, className)}
    role={"img"}
    aria-label={label}
  />
);

export default NotAvailable;
