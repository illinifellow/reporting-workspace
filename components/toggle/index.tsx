"use client";
/**
 * @file Toggle switch.
 *
 * Part of the shared component library. A single on/off control built on a NATIVE
 * `<input type="checkbox">` — so keyboard operation, focus order and screen-reader
 * announcement are the platform's — drawn as a switch: a track with a knob that slides
 * from one side to the other and takes the brand accent when it is on.
 *
 * WHY IT IS DRAWN AS A SWITCH RATHER THAN A TICK. A tick states a value. A switch states
 * a value AND that flipping it acts immediately, which is what a setting the product
 * applies the moment it changes actually does. The two are told apart by POSITION as
 * well as colour, so the state survives a reader who does not separate the hues.
 *
 * Impersonal by construction: it holds no copy (the accessible name arrives as a prop),
 * no title, and no knowledge of which setting it drives. A call site wanting a visible
 * caption renders one and passes the same words here as the accessible name; a call site
 * printing an explanation passes that element's id, so a screen reader hears the same
 * sentence a reader sees.
 *
 * Everything visible is CSS driven by the input's own `:checked` and `:disabled` states —
 * no React state moves the knob, and the knob itself is the track's `::after` rather than
 * an element of its own.
 *
 * Key dependencies: `classnames`, the workstation hover-hint engine, and the component
 * CSS module.
 */
import classnames from "classnames";
import type { ChangeEvent } from "react";
import { useHoverHint } from "@/components/hoverHint";
import styles from "@/components/toggle/index.module.scss";

/**
 * Props for {@link Toggle}.
 */
export interface ToggleProps {
  /**
   * Current value — the control is fully CONTROLLED, so this is what it renders and the
   * only thing that changes it is the consumer answering {@link ToggleProps.onChange}.
   * Required: there is no uncontrolled mode, because a setting's value lives in the
   * store, never in the control.
   */
  checked: boolean;
  /**
   * Invoked with the value the user just asked for — `true` when switching on, `false`
   * when switching off. Required. Never called while `disabled`.
   */
  onChange: (nextChecked: boolean) => void;
  /**
   * Accessible name, supplied by the consuming module from its own `strings.yaml` — this
   * control owns no copy. Required, because a switch with no name is unannounceable.
   */
  label: string;
  /**
   * Status-bar hover-hint explaining what switching this does, in the call site's own
   * words. Omitted, the control surfaces no hint — it never falls back to a native
   * tooltip.
   */
  hint?: string;
  /**
   * Id of an element that explains this setting, pointed at with `aria-describedby` so
   * the explanation is announced after the accessible name.
   */
  describedById?: string;
  /**
   * Whether the control refuses input. Defaults to `false`. A disabled switch still shows
   * its current value, dimmed, rather than disappearing.
   */
  disabled?: boolean;
  /**
   * How large the switch is drawn. `regular` is the settings screen's own size, one glyph
   * high; `compact` is the same drawing scaled down for a dense list — a menu row, a toolbar
   * dropdown — where the switch stands beside meta-sized text rather than body text.
   *
   * Defaults to `regular`. The two sizes are ONE drawing: the compact rules scale the track,
   * and the knob and its travel follow from it, so the switch can never look like two
   * different controls.
   */
  size?: "regular" | "compact";
  /** Optional extra class forwarded to the root element, for call-site layout. */
  className?: string;
}

/**
 * Renders a controlled switch.
 *
 * @param props - {@link ToggleProps}.
 * @returns The switch element wrapped in its hit-area label. Never throws and never
 *   returns `null`.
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
  /** Hover-dwell handlers surfacing the hint in the status bar; inert with no hint. */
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
        // Guarded as well as `disabled`-attributed: the attribute is what stops a real
        // pointer, but a change dispatched at the element directly (a script, an
        // automation harness) would otherwise still report a value the consumer has
        // declared is not the reader's to set.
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
