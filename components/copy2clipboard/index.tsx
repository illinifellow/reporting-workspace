"use client";
/**
 * @file A value that reads as text and copies itself on a click.
 *
 * Shows a compact token and puts a value on the clipboard, then shows a tick until the pointer
 * leaves. Used where a value is shown shortened while the full source must be copied whole. It is
 * impersonal: the accessible label and the optional hint come from the consumer's `strings.yaml`,
 * and the clipboard write is the consumer's too.
 *
 * Key dependencies: {@link useClipboardCopy}, `classnames`, `react-icons/fa6`, the dwell hints.
 */
import classnames from "classnames";
import { type ButtonHTMLAttributes, type ReactNode } from "react";
import { FaCheck, FaRegCopy } from "react-icons/fa6";
import { useClipboardCopy } from "@/components/copy2clipboard/useClipboardCopy";
import { useHoverHint } from "@/components/hoverHint";
import styles from "@/components/copy2clipboard/index.module.scss";

/**
 * Props of {@link Copy2Clipboard}: every native `<button>` attribute except `type` (fixed to
 * `"button"`, so it never submits a form). Native attributes are spread first, so `className`,
 * `aria-label`, `onClick` and `onMouseLeave` set here cannot be overridden.
 */
export interface Copy2ClipboardProps extends Omit<
  ButtonHTMLAttributes<HTMLButtonElement>,
  "type"
> {
  /** Visible text, clipped to one line; also the payload when `full` is absent. Empty is allowed. */
  text: string;
  /** Payload copied instead of `text` (a compact token, a full value); an empty string still counts. */
  full?: string;
  /** Status-bar hint from the consumer's strings; absent: the payload itself (`full ?? text`). */
  hint?: string;
  /** Accessible name of the button, from the consumer's strings (usually naming the value). */
  copyAriaLabel: string;
  /** Puts the payload on the clipboard; resolves when done, rejects when refused. Called inside the click. */
  writeToClipboard: (text: string) => Promise<void>;
  /** Extra class for call-site spacing, width and colour hooks. */
  className?: string;
  /** Called when the clipboard refused, so the consumer can tell the reader; absent: no tick, no word. */
  onCopyFailed?: (error: unknown) => void;
  /** Side of the text the glyph stands on; default `"end"`. */
  iconSide?: "start" | "end";
  /** Shown instead of `text` (the value with a leading icon); `text` stays the payload. */
  label?: ReactNode;
}

/**
 * Copies `full ?? text` through `writeToClipboard`. The copied state starts only once the write
 * resolves (a refusal calls `onCopyFailed` instead): the copy glyph turns into a tick tinted by
 * `_active`, and the state clears when the pointer leaves. The label carries the dwell hint: the
 * caller's `hint`, otherwise the untruncated payload.
 *
 * @param props - {@link Copy2ClipboardProps}.
 * @returns A `<button type="button">` holding the clipping label and the status glyph.
 */
export const Copy2Clipboard = ({
  text,
  full,
  hint,
  copyAriaLabel,
  writeToClipboard,
  className,
  onCopyFailed,
  iconSide = "end",
  label,
  ...props
}: Copy2ClipboardProps) => {
  const { isCopied, copy, reset } = useClipboardCopy({
    writeToClipboard,
    onCopyFailed,
  });
  /** The caller's hint, else the whole payload, so a clipped token still shows its full value. */
  const payloadHint = useHoverHint(hint ?? full ?? text);
  return (
    <button
      {...props}
      type={"button"}
      // Copying only reads, so a receded (inert) pane keeps it working.
      data-reads={"true"}
      className={classnames(styles.copy2clipboard, className, {
        [styles._active]: isCopied,
        [styles._iconStart]: iconSide === "start",
      })}
      aria-label={copyAriaLabel}
      onClick={() => copy(full ?? text)}
      onMouseLeave={reset}
    >
      <span className={styles.label} {...payloadHint}>
        {label ?? text}
      </span>
      {isCopied ? <FaCheck /> : <FaRegCopy />}
    </button>
  );
};

export default Copy2Clipboard;
