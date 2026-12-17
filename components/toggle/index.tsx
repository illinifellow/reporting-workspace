"use client";
/**
 * @file Toggle: one on/off control drawn as a switch.
 *
 * A NATIVE `<input type="checkbox">` with the switch role underneath, so keyboard operation, focus
 * order and screen-reader announcement stay the platform's, drawn as a track whose knob slides from
 * one side to the other and takes the accent once it is on.
 *
 * Why a switch and not a tick: a tick states a value, while a switch states a value and that
 * flipping it acts at once, which is what a setting applied the moment it changes does. The two
 * states differ by POSITION as well as colour, so the state survives a reader who does not tell the
 * hues apart.
 *
 * Impersonal: it holds no copy (the accessible name arrives as a prop), no title and no knowledge of
 * the setting it drives. A call site wanting a visible caption renders one and passes the same words
 * as the accessible name; a call site printing an explanation passes that element's id, so a screen
 * reader hears the sentence a reader sees.
 *
 * Everything visible is CSS keyed on the input's own `:checked` and `:disabled`; no React state
 * moves the knob, and the knob is the track's `::after`.
 */
import classnames from "classnames";
import type { ChangeEvent } from "react";
import { useHoverHint } from "@/components/hoverHint";
import styles from "@/components/toggle/index.module.scss";

/** Props of {@link Toggle}. */
export interface ToggleProps {
  /**
   * Current value. Fully controlled: it renders this, and only the consumer answering
   * {@link ToggleProps.onChange} changes it; a setting's value lives in the store, never here.
   */
  checked: boolean;
  /** Called with the value the reader asked for (`true` on, `false` off); never while `disabled`. */
  onChange: (nextChecked: boolean) => void;
  /** Accessible name from the consumer's `strings.yaml`; required, a nameless switch is mute. */
  label: string;
  /** Status-bar dwell hint on what flipping does; omitted, no hint and never a native tooltip. */
  hint?: string;
  /** Id of an element explaining the setting, announced after the name via `aria-describedby`. */
  describedById?: string;
  /** Refuses input while still showing its value, dimmed. Defaults to `false`. */
  disabled?: boolean;
  /**
   * Drawn size: `regular` (default, one glyph high, the settings screen's) or `compact` (the same
   * drawing scaled down for a dense list beside meta-sized text). Both are ONE drawing: compact
   * restates the track only, and knob and travel follow.
   */
  size?: "regular" | "compact";
  /** Extra class on the root label, for call-site layout. */
  className?: string;
}

/**
 * Renders a controlled switch.
 *
 * @param props - {@link ToggleProps}.
 * @returns The switch inside its hit-area label; never `null`, never throws.
 */
export const Toggle = ({
  checked,
  onChange,
  label,
  hint,
  describedById,
  disabled = false,
  size = "regular",
  className,
}: ToggleProps) => {
  /** Dwell handlers publishing the hint to the status bar; inert without a hint. */
  const hintHandlers = useHoverHint(hint);
  return (
    <label
      className={classnames(styles.toggle, className, {
        [styles._compact]: size === "compact",
        [styles._disabled]: disabled,
      })}
      {...hintHandlers}
    >
      <input
        className={styles.input}
        type={"checkbox"}
        role={"switch"}
        checked={checked}
        disabled={disabled}
        aria-label={label}
        aria-describedby={describedById}
        // Guarded besides the attribute: `disabled` stops a real pointer, while a change
        // dispatched at the element directly (a script, an automation harness) would still
        // report a value the consumer declared is not the reader's to set.
        onChange={(changeEvent: ChangeEvent<HTMLInputElement>) => {
          if (disabled) return;
          onChange(changeEvent.target.checked);
        }}
      />
      <span className={styles.track} aria-hidden={true} />
    </label>
  );
};

export default Toggle;
