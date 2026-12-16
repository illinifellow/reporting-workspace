/**
 * @file keyBadge — an impersonal keyboard-shortcut badge: a row of individual key caps
 * (`<kbd>`) rendered from a list of key tokens.
 *
 * VS-Code-style shortcut hints show each key as its own small cap (e.g. `⌘` `K`)
 * rather than one run-together string. This universal building block owns only
 * that presentation; the tokens (already resolved for the host OS by the caller)
 * and any layout tweaks arrive from the consumer. It makes no assumption about
 * where it is used.
 *
 * IT LIVES IN THE SHARED LAYER BECAUSE IT HAS TWO CONSUMERS. It was written for the welcome
 * screen's shortcut list and kept in that module's own folder, which is correct for a component
 * only one module uses; the settings screen now shows the viewer's overlay key beside its switch,
 * and a shared thing living inside one module's folder makes that module a dependency of
 * everything that borrows from it. A third shortcut hint takes it from here.
 *
 * Key dependencies: React, the keyBadge CSS module.
 */
import styles from "@/components/keyBadge/index.module.scss";

/**
 * Props for {@link KeyBadge}.
 */
export interface KeyBadgeProps {
  /** Ordered key-cap tokens to render, e.g. `["⌘", "K"]` or `["Ctrl", "Enter"]`. */
  keys: string[];
  /** Class applied to the wrapping row for call-site spacing/alignment. */
  className?: string;
  /** Accessible name of the row, e.g. "Keyboard shortcut"; absent leaves the row unnamed. */
  label?: string;
}

/**
 * Renders a shortcut as a sequence of individual key caps.
 *
 * Each token becomes a `<kbd>` cap; an empty list renders nothing. Purely
 * presentational — it neither resolves the host modifier nor binds any handler.
 *
 * @param props - {@link KeyBadgeProps}.
 * @returns The key-cap row, or `null` when no keys are supplied.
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
