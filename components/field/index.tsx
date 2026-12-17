"use client";
/**
 * @file Field: the single-line text control every text entry of the workstation is drawn by.
 *
 * One `<input>` inside a box with the opted-in parts, all inside the box: a leading glyph (which
 * takes the accent while the input has focus), the inline clear (×) button once there is text, one
 * trailing action button (pressed state, dwell hint), a unit written right after the typed value
 * (`12` → `12 mm`), an offered suggestion the empty input can accept with Enter or its tick button,
 * a label above and an error line below. A read-only box keeps full opacity; presses on the action
 * and accept buttons never take focus from the text.
 *
 * Clearing writes the empty value through the native `HTMLInputElement` setter and dispatches a
 * bubbling `input` event, so a controlled consumer and any form library receive it as typing.
 *
 * Impersonal: every word arrives as a prop from the consumer's `strings.yaml`.
 */
import { Presence } from "@/components/presence";
import classnames from "classnames";
import { IoIosClose } from "react-icons/io";
import { LuCheck } from "react-icons/lu";
import {
  useRef,
  useState,
  type ChangeEvent,
  type ComponentType,
  type CSSProperties,
  type InputHTMLAttributes,
  type KeyboardEvent,
  type MouseEvent,
  type ReactNode,
} from "react";
import { useHoverHint } from "@/components/hoverHint";
import styles from "@/components/field/index.module.scss";

/** Props of {@link Field}. */
export interface FieldProps {
  /** Extra class on the root `<label>`. */
  className?: string | null;
  /** Text above the box; absent, none. */
  label?: string;
  /** Glyph at the leading edge inside the box; absent, none. */
  leftIcon?: ComponentType;
  /** Node appended inside the box after the buttons; absent, none. */
  rightAdornment?: ReactNode;
  /** Glyph of the trailing action button; drawn only together with `onActionPress`. */
  actionIcon?: ComponentType;
  /** Accessible name and dwell hint of the action button. */
  actionLabel?: string;
  /** Called on a press of the action button; absent, no button. */
  onActionPress?: () => void;
  /** Pressed state of the action button (`aria-pressed`, accent). Defaults to `false`. */
  isActionActive?: boolean;
  /**
   * Text of a value the EMPTY input offers in the placeholder's place, with a tick button; Enter
   * accepts it too. Drawn only together with `onAcceptSuggestion`.
   */
  suggestion?: string;
  /** Accepts the offered suggestion; absent, no suggestion. */
  onAcceptSuggestion?: () => void;
  /** Accessible name and dwell hint of the accept button. */
  acceptSuggestionLabel?: string;
  /**
   * Unit written muted right after a CONTROLLED value (`mm`, `°`), outside the value; room for it
   * is reserved whether or not there is text, so typing never moves it.
   */
  unit?: string;
  /** Error state: recolours the edge; a non-empty string is also printed below the box. */
  error?: string | boolean;
  /** Accessible name of the input. */
  ariaLabel?: string;
  /** Focuses the input on mount unless disabled. */
  autoFocus?: boolean;
  /** Native attributes spread on the `<input>` (`value`, `onChange`, `type`, `name`, …). */
  inputProps?: InputHTMLAttributes<HTMLInputElement>;
  /** Regular-expression source the WHOLE text must match while typing; a refused edit is dropped. */
  allowedPattern?: string;
  /** Accessible name of the clear (×) button. */
  clearInputAriaLabel?: string;
}

/**
 * Coerces an input `value`/`defaultValue` to a string for the empty-state check.
 *
 * @param candidate - Raw value.
 * @returns The value as a string; empty for nullish.
 */
const stringifyInputValue = (candidate: unknown) =>
  typeof candidate === "string" ? candidate : String(candidate ?? "");

/**
 * Renders the field.
 *
 * @param props - {@link FieldProps}.
 * @returns The `<label>` holding the optional label, the box with its parts and the error line.
 */
const Field = ({
  className = null,
  label,
  leftIcon: LeftIcon,
  rightAdornment,
  actionIcon: ActionIcon,
  actionLabel,
  onActionPress,
  isActionActive = false,
  suggestion,
  onAcceptSuggestion,
  acceptSuggestionLabel,
  unit,
  error,
  ariaLabel,
  autoFocus,
  inputProps,
  allowedPattern,
  clearInputAriaLabel,
}: FieldProps) => {
  /** The editable input. */
  const inputRef = useRef<HTMLInputElement | null>(null);
  const {
    onChange: inputOnChange,
    disabled: inputDisabled,
    value: inputValue,
    defaultValue: inputDefaultValue,
    name: inputName,
    type: inputType,
    ...inputRest
  } = inputProps ?? {};
  /** Whether the input is controlled (a `value` is given). */
  const isControlledInput = inputValue !== undefined;
  /** The controlled value as a string. */
  const stringifiedInputValue = stringifyInputValue(inputValue);
  /** Whether an UNCONTROLLED input holds text, tracked from its own changes. */
  const [hasUncontrolledValue, setHasValue] = useState(
    stringifyInputValue(inputDefaultValue).length > 0,
  );
  /** Whether the input holds text; shows the clear button. */
  const hasValue = isControlledInput
    ? stringifiedInputValue.length > 0
    : hasUncontrolledValue;
  /** The last text `allowedPattern` accepted; an uncontrolled input returns to it on a refused edit. */
  const acceptedInputValueRef = useRef(stringifyInputValue(inputDefaultValue));
  /** Whether the edge shows the error colour. */
  const hasError =
    error === true || (typeof error === "string" && error !== "");
  /** The message printed below the box, when a non-empty string. */
  const errorMessage = typeof error === "string" && error !== "" ? error : null;

  /**
   * Drops an edit `allowedPattern` refuses; otherwise records it and forwards the change.
   *
   * @param event - The input's change event.
   */
  const handleInputChange = (event: ChangeEvent<HTMLInputElement>) => {
    // A locked field takes nothing, whatever dispatched the event.
    if (event.target.readOnly || event.target.disabled) return;
    const nextValue = event.target.value;
    if (
      allowedPattern &&
      !new RegExp(`^(?:${allowedPattern})$`).test(nextValue)
    ) {
      // React puts a controlled input back by itself once its value stays unchanged.
      if (!isControlledInput)
        event.target.value = acceptedInputValueRef.current;
      return;
    }
    acceptedInputValueRef.current = nextValue;
    setHasValue(nextValue.length > 0);
    inputOnChange?.(event);
  };

  /**
   * Empties the input through the native value setter (bypassing React's value tracking), then
   * dispatches a bubbling `input` event so controlled consumers receive it, and refocuses the input.
   *
   * @param event - Click on the clear button.
   */
  const handleClear = (event: MouseEvent<HTMLButtonElement>) => {
    event.preventDefault();
    if (inputRef.current) {
      const nativeInputValueSetter = Object.getOwnPropertyDescriptor(
        HTMLInputElement.prototype,
        "value",
      )?.set;
      nativeInputValueSetter?.call(inputRef.current, "");
      inputRef.current.dispatchEvent(
        new Event("input", { bubbles: true, cancelable: true }),
      );
      inputRef.current.focus();
    }
    setHasValue(false);
  };

  /** Whether the trailing action button is drawn. */
  const hasAction = Boolean(ActionIcon && onActionPress);
  /** Unit characters reserved, value or not, so typing never moves the unit; `null`, none. */
  const unitChars = unit && isControlledInput ? unit.length : null;
  /** Whether room for a unit is reserved. */
  const reservesUnit = unitChars !== null;
  /** Whether the unit is drawn after the value. */
  const showsUnit = reservesUnit && hasValue;
  /** Dwell hint of the action button. */
  const actionHint = useHoverHint(hasAction ? actionLabel : undefined);
  /** Whether the empty input offers its suggestion. */
  const offersSuggestion =
    !hasValue && Boolean(suggestion && onAcceptSuggestion);
  /** Whether the offered suggestion can be accepted now (the input takes input). */
  const canAcceptSuggestion =
    offersSuggestion && !inputDisabled && !inputRest.readOnly;
  /** Dwell hint of the accept button, kept while inert so the reader learns why. */
  const acceptSuggestionHint = useHoverHint(
    offersSuggestion ? acceptSuggestionLabel : undefined,
  );

  /**
   * Enter in the empty input accepts the suggestion; every key then reaches the caller's handler.
   *
   * @param event - The input's key event.
   */
  const handleInputKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (canAcceptSuggestion && event.key === "Enter") {
      event.preventDefault();
      onAcceptSuggestion?.();
    }
    inputRest.onKeyDown?.(event);
  };

  return (
    <label
      className={classnames(
        styles.field,
        styles._input,
        { [styles._error]: hasError },
        className,
      )}
    >
      {label ? <span className={styles.label}>{label}</span> : null}
      <span
        className={classnames(styles.box, {
          [styles._withIcon]: LeftIcon,
          [styles._withAction]: hasAction,
          [styles._withUnit]: reservesUnit,
          [styles._suggesting]: offersSuggestion,
        })}
        style={
          reservesUnit
            ? ({ "--fieldUnitChars": unitChars } as CSSProperties)
            : undefined
        }
      >
        <Presence<HTMLButtonElement>
          open={hasValue && !inputDisabled && !inputRest.readOnly}
        >
          {({ ref, exitProps }) => (
            <button
              ref={ref}
              {...exitProps}
              type={"button"}
              className={styles.close}
              onClick={handleClear}
              aria-label={clearInputAriaLabel ?? ""}
            >
              <IoIosClose />
            </button>
          )}
        </Presence>
        <input
          ref={inputRef}
          type={inputType ?? "text"}
          className={styles.inputControl}
          name={inputName}
          aria-label={ariaLabel}
          disabled={inputDisabled}
          autoFocus={autoFocus && !inputDisabled}
          value={inputValue}
          defaultValue={inputDefaultValue}
          onChange={handleInputChange}
          {...inputRest}
          placeholder={offersSuggestion ? suggestion : inputRest.placeholder}
          onKeyDown={handleInputKeyDown}
        />
        {showsUnit ? (
          <span className={styles.unit} aria-hidden={"true"}>
            <span className={styles.unitText}>{stringifiedInputValue}</span>
            {unit}
          </span>
        ) : null}
        {LeftIcon ? <LeftIcon /> : null}
        {offersSuggestion ? (
          <button
            type={"button"}
            className={classnames(styles.action, styles.accept)}
            aria-label={acceptSuggestionLabel}
            aria-disabled={!canAcceptSuggestion}
            onMouseDown={(event) => event.preventDefault()}
            onClick={canAcceptSuggestion ? onAcceptSuggestion : undefined}
            {...acceptSuggestionHint}
          >
            <LuCheck />
          </button>
        ) : null}
        {hasAction && ActionIcon ? (
          <button
            type={"button"}
            className={classnames(styles.action, {
              [styles._active]: isActionActive,
            })}
            aria-label={actionLabel}
            aria-pressed={isActionActive}
            disabled={inputDisabled || Boolean(inputRest.readOnly)}
            onMouseDown={(event) => event.preventDefault()}
            onClick={onActionPress}
            {...actionHint}
          >
            <ActionIcon />
          </button>
        ) : null}
        {rightAdornment}
      </span>
      <Presence<HTMLSpanElement, typeof errorMessage> value={errorMessage}>
        {({ ref, exitProps }, message) => (
          <span ref={ref} {...exitProps} className={styles.error}>
            {message}
          </span>
        )}
      </Presence>
    </label>
  );
};

export default Field;
