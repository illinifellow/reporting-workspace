"use client";
/**
 * @file FieldArea: the multi-line text field's chrome around a text body the consumer renders.
 *
 * The box is the field's plate (the field well, its hairline, its radius, the accent edge on hover
 * while editable, the outline while the body has focus); over it sit the in-field affordances, all
 * at one inset from the box edges: the character counter pill at the bottom-end, a status pill at
 * the bottom-start and the copy button at the top-end.
 *
 * The counter shows while the box is hovered or focused and by itself once the count passes two
 * thirds of the limit (warning tint) or reaches it (error tint). It is drawn only while the field is
 * editable. The bottom pills float over the body's bottom corners; the body runs to the box's foot and
 * keeps the pill row as padding after its content (`--fieldAffordanceRow`), so its last line scrolls
 * clear of them, and it keeps an end gutter for the copy button (`--fieldAffordanceGutter`), so no
 * text runs under an affordance. A consumer's own end-side controls sit in that gutter, on the copy
 * button's axis.
 *
 * Impersonal: every word arrives as a prop from the consumer's `strings.yaml`.
 */
import { Presence } from "@/components/presence";
import classnames from "classnames";
import type { ReactNode } from "react";
import { FaCheck, FaRegCopy } from "react-icons/fa6";
import { useClipboardCopy } from "@/components/copy2clipboard/useClipboardCopy";
import { useHoverHint } from "@/components/hoverHint";
import styles from "@/components/field/index.module.scss";

/** Share of the limit past which the counter warns. */
const WARN_SHARE = 2 / 3;

/** Level of a count against its limit. */
export type FieldCounterLevel = "normal" | "warn" | "error";

/**
 * @param count - Characters used.
 * @param limit - Characters allowed.
 * @returns `error` at or past the limit, `warn` past two thirds of it, else `normal`.
 */
export const fieldCounterLevel = (
  count: number,
  limit: number,
): FieldCounterLevel =>
  count >= limit ? "error" : count > limit * WARN_SHARE ? "warn" : "normal";

/** The character counter of a {@link FieldArea}. */
export interface FieldAreaCounter {
  /** Characters used. */
  count: number;
  /** Characters allowed. */
  limit: number;
  /** Accessible name of the counter (the count in words). */
  label: string;
}

/** The copy button of a {@link FieldArea}. */
export interface FieldAreaCopy {
  /** The text the button copies, read at the press. */
  text: () => string;
  /** Writes the text to the clipboard; resolves once written. */
  writeToClipboard: (text: string) => Promise<void>;
  /** Accessible name and hover hint of the button. */
  copyLabel: string;
  /** Accessible name and hover hint once the text is copied. */
  copiedLabel: string;
  /** Called when the write is refused. */
  onCopyFailed?: (error: unknown) => void;
}

/** Props of {@link FieldArea}. */
export interface FieldAreaProps {
  /**
   * Renders the text body. It receives the class that gives the body the field's text inset (and
   * the room kept for the affordances); the body puts it on its own scrolling element.
   */
  children: (controlClassName: string) => ReactNode;
  /** Class on the field's root; the box reads `--fieldAreaBorderWidth`, `--fieldAreaRadius`,
   * `--fieldAreaInsetBlock`, `--fieldAreaInsetInline` and `--fieldLockedOpacity` from it. */
  className?: string;
  /** The field flexes to its parent's full height. */
  fill?: boolean;
  /** The text is read, not typed: no hover accent, no counter, the box at `--fieldLockedOpacity`. */
  readOnly?: boolean;
  /** The character counter at the bottom-end; absent → none. */
  counter?: FieldAreaCounter;
  /** Content of the status pill at the bottom-start; mounted only while the status applies. */
  statusAdornment?: ReactNode;
  /** The copy button at the top-end; absent → none. */
  copy?: FieldAreaCopy;
}

/**
 * The copy button: copies the text and shows the tick once the write resolved, clearing it when
 * the pointer leaves. Its label is also its hover hint.
 *
 * @param props - {@link FieldAreaCopy}.
 * @returns The `<button type="button">` with the copy or tick glyph.
 */
const CopyButton = ({
  text,
  writeToClipboard,
  copyLabel,
  copiedLabel,
  onCopyFailed,
}: FieldAreaCopy) => {
  const { isCopied, copy, reset } = useClipboardCopy({
    writeToClipboard,
    onCopyFailed,
  });
  const label = isCopied ? copiedLabel : copyLabel;
  const hint = useHoverHint(label);
  return (
    <button
      type={"button"}
      className={classnames(styles.copyButton, { [styles._copied]: isCopied })}
      aria-label={label}
      {...hint}
      onClick={() => copy(text())}
      onPointerLeave={() => {
        reset();
        hint.onPointerLeave?.();
      }}
    >
      {isCopied ? <FaCheck /> : <FaRegCopy />}
    </button>
  );
};

/**
 * The multi-line field: the plate and its in-field affordances around a consumer's text body.
 *
 * @param props - {@link FieldAreaProps}.
 * @returns The field block.
 */
export const FieldArea = ({
  children,
  className,
  fill = false,
  readOnly = false,
  counter,
  statusAdornment,
  copy,
}: FieldAreaProps) => {
  const showsCounter = !!counter && !readOnly;
  const level = counter
    ? fieldCounterLevel(counter.count, counter.limit)
    : null;
  return (
    <div
      className={classnames(
        styles.field,
        styles._textarea,
        {
          [styles._fill]: fill,
          [styles._copyable]: !!copy,
        },
        className,
      )}
    >
      <div className={styles.box} data-readonly={readOnly}>
        {children(styles.areaControl)}
        {showsCounter && counter ? (
          <span
            className={classnames(styles.counter, {
              [styles._warn]: level === "warn",
              [styles._error]: level === "error",
            })}
            data-level={level}
            role={"meter"}
            aria-valuenow={counter.count}
            aria-valuemin={0}
            aria-valuemax={counter.limit}
            aria-label={counter.label}
          >
            {counter.count}/{counter.limit}
          </span>
        ) : null}
        <Presence<HTMLSpanElement, typeof statusAdornment>
          value={statusAdornment}
        >
          {({ ref, exitProps }, status) => (
            <span ref={ref} {...exitProps} className={styles.status}>
              {status}
            </span>
          )}
        </Presence>
        {copy ? <CopyButton {...copy} /> : null}
      </div>
    </div>
  );
};

export default FieldArea;
