"use client";
/**
 * @file Radios: a group of pill options of which one (or none) is chosen.
 *
 * Each option is a `<label role="radio">` pill; a press chooses it, a press on the chosen one clears
 * the choice (`onChange(null)`), so a consumer needing a required choice ignores `null`. Enter and
 * Space act as a press. An option may carry its own colour (`--optionColor`, the chosen fill and
 * hover edge) and its own text colour while unchosen (`--optionTextColor`). A `highlightValue` draws
 * an immutable reference value with a dashed edge; a `default` option reads as chosen while nothing
 * is.
 *
 * It renders the pills only, with no wrapper, so the caller lays them out in its own row. One dwell
 * hint is shared by every pill. Impersonal: every label and colour comes from the call site.
 */
import classnames from "classnames";
import type { CSSProperties, KeyboardEvent, LabelHTMLAttributes } from "react";
import { useHoverHint } from "@/components/hoverHint";
import styles from "@/components/radios/index.module.scss";

/** One option. */
interface RadioOptionDefinition {
  /** Visible label, already in the language in force. */
  label?: string;
  /** Accent of the pill, as `--optionColor`. */
  color?: string;
  /** Text colour while unchosen, as `--optionTextColor`; absent, the group's own ink. */
  textColor?: string;
  /** Marks the configuration default, shown chosen while no value is. */
  default?: boolean;
}

/** Props of {@link Radios}; other label attributes land on every pill. */
interface RadiosProps extends Omit<
  LabelHTMLAttributes<HTMLLabelElement>,
  "onChange"
> {
  /** Group name, kept for form semantics of the call site. */
  name?: string;
  /** Options by key, in display order. */
  options?: Record<string, RadioOptionDefinition>;
  /** The chosen key (controlled); `null` or absent, none (or the default). */
  value?: string | null;
  /** Called with the pressed key, or `null` when the chosen one is pressed again; never while disabled. */
  onChange?: (nextValue: string | null) => void;
  /** An immutable reference value drawn with a dashed edge. */
  highlightValue?: string | null;
  /** Inert and dimmed, in place. */
  disabled?: boolean;
  /** Dwell hint shared by every pill, from the consumer's `strings.yaml`. */
  optionHint?: string;
}

/**
 * Renders the option pills.
 *
 * @param props - {@link RadiosProps}.
 * @returns The array of pill labels.
 */
const Radios = ({
  options = {},
  value,
  onChange,
  highlightValue = null,
  disabled = false,
  optionHint,
  ...rest
}: RadiosProps) => {
  /** One handler set for every pill: one hint describes the whole group. */
  const optionHintHandlers = useHoverHint(optionHint);
  /** Option keys in configuration order. */
  const optionKeys = Object.keys(options);
  /** The value shown chosen: the controlled one, else the configuration default. */
  const shownValue =
    value ?? optionKeys.find((key) => options[key]?.default === true) ?? null;

  /**
   * Chooses an option, or clears the choice when it is already chosen.
   *
   * @param option - The pressed key.
   */
  const handleOptionToggle = (option: string) => {
    const isSame = String(shownValue) === String(option);
    if (disabled) return;
    onChange?.(isSame ? null : option);
  };

  /**
   * Enter and Space press the focused pill.
   *
   * @param option - The pill's key.
   * @returns Its key handler.
   */
  const handleOptionKeyDown =
    (option: string) => (event: KeyboardEvent<HTMLLabelElement>) => {
      if (event.key !== "Enter" && event.key !== " ") return;
      event.preventDefault();
      handleOptionToggle(option);
    };

  return optionKeys.map((option) => {
    const optionLabel = options[option]?.label ?? "";
    const optionColor = options[option]?.color;
    const optionTextColor = options[option]?.textColor;
    const optionStyle =
      optionColor || optionTextColor
        ? ({
            ...(optionColor ? { "--optionColor": optionColor } : {}),
            ...(optionTextColor
              ? { "--optionTextColor": optionTextColor }
              : {}),
          } as CSSProperties)
        : undefined;
    const isChosen = String(shownValue) === String(option);
    return (
      <label
        key={option}
        className={classnames(styles.radios, {
          [styles._withColor]: !!optionColor,
          [styles._withTextColor]: !!optionTextColor,
          [styles._active]: isChosen,
          [styles._highlighted]:
            highlightValue !== null &&
            String(highlightValue) === String(option),
        })}
        style={optionStyle}
        role={"radio"}
        tabIndex={disabled ? -1 : 0}
        aria-label={optionLabel}
        aria-checked={isChosen}
        aria-disabled={disabled}
        onClick={() => handleOptionToggle(option)}
        onKeyDown={handleOptionKeyDown(option)}
        {...optionHintHandlers}
        {...rest}
      >
        {optionLabel}
      </label>
    );
  });
};

export default Radios;
