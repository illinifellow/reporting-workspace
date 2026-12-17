"use client";
/**
 * @file Input: the single-line text input, a thin preset over {@link Field}.
 *
 * Keeps the `Input` name and the native `InputHTMLAttributes` API (plus a leading `Icon` and a
 * `label`) for single-line call sites such as a search or a filter; rendering, styles and behaviour,
 * the inline clear (×) button and its native-event dispatch included, all live in {@link Field}.
 */
import type { ComponentType, InputHTMLAttributes } from "react";
import Field from "@/components/field";

/** Props of {@link Input}: native input attributes plus the Field extras. */
interface InputProps extends Omit<
  InputHTMLAttributes<HTMLInputElement>,
  "title"
> {
  /** Glyph drawn inside the box at the leading edge. */
  Icon?: ComponentType;
  /** Text above the box. */
  label?: string;
  /** Error state: recolours the edge; a string is also printed below. */
  error?: string | boolean;
  /** Accessible name of the clear (×) button, from the consumer's `strings.yaml`. */
  clearInputAriaLabel?: string;
  /** Regular-expression source the whole text must match while typing; see {@link Field}. */
  allowedPattern?: string;
  /** Glyph of the trailing action button; drawn only with `onActionPress`. */
  actionIcon?: ComponentType;
  /** Accessible name and dwell hint of the action button. */
  actionLabel?: string;
  /** Called on a press of the action button; absent, no button. */
  onActionPress?: () => void;
  /** Pressed state of the action button. Defaults to `false`. */
  isActionActive?: boolean;
  /** Unit drawn muted after a controlled value; see {@link Field}. */
  unit?: string;
  /** Value the empty input offers in the placeholder's place; see {@link Field}. */
  suggestion?: string;
  /** Accepts the offered suggestion; absent, no suggestion. */
  onAcceptSuggestion?: () => void;
  /** Accessible name and dwell hint of the accept button. */
  acceptSuggestionLabel?: string;
}

/**
 * Renders a single-line input through {@link Field}: icon, label and root class become Field
 * props, every other native attribute (`value`, `onChange`, `type`, `name`, …) goes to the input.
 *
 * @param props - {@link InputProps}.
 * @returns The input {@link Field}.
 */
const Input = ({
  Icon,
  className,
  label,
  error,
  clearInputAriaLabel,
  allowedPattern,
  actionIcon,
  actionLabel,
  onActionPress,
  isActionActive,
  unit,
  suggestion,
  onAcceptSuggestion,
  acceptSuggestionLabel,
  ...rest
}: InputProps) => (
  <Field
    leftIcon={Icon}
    label={label}
    error={error}
    className={className}
    clearInputAriaLabel={clearInputAriaLabel}
    allowedPattern={allowedPattern}
    actionIcon={actionIcon}
    actionLabel={actionLabel}
    onActionPress={onActionPress}
    isActionActive={isActionActive}
    unit={unit}
    suggestion={suggestion}
    onAcceptSuggestion={onAcceptSuggestion}
    acceptSuggestionLabel={acceptSuggestionLabel}
    inputProps={rest}
  />
);

export default Input;
