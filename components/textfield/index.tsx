"use client";
/**
 * @file TextField: the one single-line text entry of the workstation.
 *
 * Impersonal: every word and value comes from the caller. The field look (fill, hairline, radius,
 * focus ring) is drawn once here, so every text entry reads the same. Optional parts, all inside
 * the box: a leading glyph (which takes the accent while the field has focus), a clear button that
 * appears once there is text, one action button at the trailing end (pressed state, hover hint),
 * a unit written right after the typed value (`12` → `12 mm`), a label above and an error line
 * below. A read-only field dims. A press on the action or clear button never steals focus from the
 * text.
 */
import classnames from "classnames";
import {
  useRef,
  type ComponentType,
  type CSSProperties,
  type InputHTMLAttributes,
  type RefObject,
  type SVGProps,
} from "react";
import { LuX } from "react-icons/lu";
import { useDwellHint } from "@/components/dwellhint";
import styles from "@/components/textfield/index.module.scss";

/** A glyph component. */
type Glyph = ComponentType<SVGProps<SVGSVGElement>>;

/** Props of {@link TextField}; other `<input>` attributes land on the input. */
export interface TextFieldProps extends Omit<
  InputHTMLAttributes<HTMLInputElement>,
  "value" | "onChange"
> {
  /** The text. */
  value: string;
  /** Called with the new text (typing, or "" from the clear button). */
  onChange: (value: string) => void;
  /** Accessible name; the label's text when a label is shown. */
  ariaLabel?: string;
  /** Text above the box. */
  label?: string;
  /** Leading glyph (a search field's magnifier). */
  Icon?: Glyph;
  /** Name of the clear button; no clear button without it. */
  clearLabel?: string;
  /** One button at the trailing end. */
  action?: {
    Icon: Glyph;
    label: string;
    onPress: () => void;
    active?: boolean;
    hint?: string;
  };
  /** Unit written after the value. */
  unit?: string;
  /** Error: a message line, or `true` to mark the box only. */
  error?: string | boolean;
  /** Ref of the `<input>`, for a caller that focuses it. */
  inputRef?: RefObject<HTMLInputElement>;
  /** Class of the outer element. */
  className?: string;
}

/**
 * Renders the field.
 *
 * @param props - See {@link TextFieldProps}.
 * @returns The label element holding the box (and the error line).
 */
export const TextField = ({
  value,
  onChange,
  ariaLabel,
  label,
  Icon,
  clearLabel,
  action,
  unit,
  error,
  inputRef,
  className,
  disabled,
  readOnly,
  type = "text",
  ...inputAttributes
}: TextFieldProps) => {
  const innerRef = useRef<HTMLInputElement>(null);
  const fieldRef = inputRef ?? innerRef;
  const actionHint = useDwellHint(action?.hint ?? action?.label);
  const editable = !disabled && !readOnly;
  const clearable = Boolean(clearLabel && value && editable);
  const keepFocus = {
    onMouseDown: (event: { preventDefault: () => void }) =>
      event.preventDefault(),
  };
  return (
    <label
      className={classnames(
        styles.field,
        { [styles._error]: error },
        className,
      )}
    >
      {label && <span className={styles.label}>{label}</span>}
      <span
        className={classnames(styles.box, {
          [styles._withIcon]: Icon,
          [styles._withAction]: action,
          [styles._withUnit]: unit,
          [styles._clearable]: clearable,
        })}
        style={
          unit
            ? ({ "--textFieldUnitChars": unit.length } as CSSProperties)
            : undefined
        }
      >
        <input
          ref={fieldRef}
          type={type}
          className={styles.input}
          aria-label={ariaLabel ?? label}
          aria-invalid={Boolean(error) || undefined}
          disabled={disabled}
          readOnly={readOnly}
          value={value}
          onChange={(event) => onChange(event.target.value)}
          {...inputAttributes}
        />
        {Icon && <Icon className={styles.glyph} aria-hidden={"true"} />}
        {unit && (
          <span className={styles.unit} aria-hidden={"true"}>
            <span className={styles.unitSpacer}>{value}</span>
            {unit}
          </span>
        )}
        {clearable && (
          <button
            type={"button"}
            className={styles.clear}
            aria-label={clearLabel}
            {...keepFocus}
            onClick={() => {
              onChange("");
              fieldRef.current?.focus();
            }}
          >
            <LuX aria-hidden={"true"} />
          </button>
        )}
        {action && (
          <button
            type={"button"}
            className={classnames(styles.action, {
              [styles._active]: action.active,
            })}
            aria-label={action.label}
            aria-pressed={action.active}
            disabled={!editable}
            {...keepFocus}
            {...actionHint}
            onClick={action.onPress}
          >
            <action.Icon aria-hidden={"true"} />
          </button>
        )}
      </span>
      {typeof error === "string" && (
        <span className={styles.error}>{error}</span>
      )}
    </label>
  );
};

export default TextField;
