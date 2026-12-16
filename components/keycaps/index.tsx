/**
 * @file KeyCaps: a keyboard shortcut drawn as one small cap per key (`⌘` `K`), not as one run of
 * text.
 *
 * Impersonal: the caller passes keys already worded for the reader's system, and an optional name
 * for the group. Shared by the welcome screen, the command palette, settings and the shortcut views.
 */
import classnames from "classnames";
import styles from "@/components/keycaps/index.module.scss";

/** Props of {@link KeyCaps}. */
export interface KeyCapsProps {
  /** Keys in pressing order, e.g. `["⌘", "K"]`. */
  keys: readonly string[];
  /** Extra class on the row. */
  className?: string;
  /** Accessible name of the group ("Keyboard shortcut"); unnamed when absent. */
  label?: string;
}

/**
 * Draws the shortcut.
 *
 * @param props - See {@link KeyCapsProps}.
 * @returns A row of `<kbd>` caps, or nothing for an empty list.
 */
export const KeyCaps = ({ keys, className, label }: KeyCapsProps) =>
  keys.length ? (
    <span
      className={classnames(styles.keycaps, className)}
      role={label ? "group" : undefined}
      aria-label={label}
    >
      {keys.map((key, position) => (
        <kbd key={`${key}-${position}`} className={styles.cap}>
          {key}
        </kbd>
      ))}
    </span>
  ) : null;

export default KeyCaps;
