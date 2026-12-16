"use client";
/**
 * @file Switch: one on/off setting that takes effect the moment it flips.
 *
 * A native checkbox with the switch role underneath (so keys, focus and screen readers behave as
 * the platform's own), drawn as a track whose knob slides across and turns accent when on. A
 * switch rather than a tick, because it says the change applies at once, and the state shows by
 * the knob's side as well as by colour. Everything it draws follows the input's `:checked` and
 * `:disabled` states in CSS; the knob is the track's `::after`.
 *
 * Impersonal: the accessible name, the hint and the id of a visible explanation come from the
 * caller. Controlled only: the value lives in the store, the switch reports wishes.
 */
import classnames from "classnames";
import { useHoverHint } from "@/components/hoverHint";
import styles from "@/components/switch/index.module.scss";

/** Props of {@link Switch}. */
export interface SwitchProps {
  /** Whether it is on; the switch shows this and nothing else. */
  checked: boolean;
  /** Called with the wished state when the reader flips it; never while disabled. */
  onChange: (on: boolean) => void;
  /** Accessible name (the visible caption's words, when there is one). */
  label: string;
  /** Hover explanation (for a disabled switch, why). */
  hint?: string;
  /** Id of the element whose text explains the setting. */
  describedById?: string;
  /** Inert and dimmed, in place. */
  disabled?: boolean;
  /** `regular` (default) or `compact`, for dense rows. */
  size?: "regular" | "compact";
  /** Extra class on the outer label. */
  className?: string;
}

/**
 * Renders the switch.
 *
 * @param props - See {@link SwitchProps}.
 * @returns The label holding the hidden input and the drawn track.
 */
export const Switch = ({
  checked,
  onChange,
  label,
  hint,
  describedById,
  disabled = false,
  size = "regular",
  className,
}: SwitchProps) => (
  <label
    className={classnames(styles.switch, className, {
      [styles._compact]: size === "compact",
      [styles._disabled]: disabled,
    })}
    {...useHoverHint(hint)}
  >
    <input
      className={styles.input}
      type={"checkbox"}
      role={"switch"}
      checked={checked}
      disabled={disabled}
      aria-label={label}
      aria-describedby={describedById}
      onChange={({ target }) => !disabled && onChange(target.checked)}
    />
    <span className={styles.track} aria-hidden={true} />
  </label>
);

export default Switch;
