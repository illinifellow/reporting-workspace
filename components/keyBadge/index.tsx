/**
 * @file keyBadge — a keyboard shortcut drawn as a row of separate key caps (`<kbd>`), one per key
 * token (`⌘` `K`), never one run-together string. Impersonal: the tokens, already resolved for the
 * reader's system, and any layout tweaks come from the consumer.
 *
 * Key dependencies: React, the keyBadge CSS module.
 */
import styles from "@/components/keyBadge/index.module.scss";

/** Props of {@link KeyBadge}. */
export interface KeyBadgeProps {
  /** Key tokens in press order, one cap each; empty renders nothing. */
  keys: readonly string[];
  /** Extra class for call-site layout and the `--keyCapColor` / `--keyCapBorderColor` hooks. */
  className?: string;
  /** Accessible name of the whole shortcut; given, the row becomes a labelled group. */
  label?: string;
}

/**
 * @param props - {@link KeyBadgeProps}.
 * @returns A row of key caps, or `null` when there are no keys.
 */
export const KeyBadge = ({ keys, className, label }: KeyBadgeProps) => {
  if (!keys.length) return null;
  return (
    <span
      className={
        className ? `${styles.keyBadge} ${className}` : styles.keyBadge
      }
      role={label ? "group" : undefined}
      aria-label={label}
    >
      {keys.map((keyToken, index) => (
        <kbd key={`${keyToken}-${index}`} className={styles.key}>
          {keyToken}
        </kbd>
      ))}
    </span>
  );
};

export default KeyBadge;
