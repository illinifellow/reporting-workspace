/**
 * A value printed as text that copies itself on a press: the text stays as it is, a short
 * confirmation replaces nothing and takes no room (it is a state of the same box).
 */
import classnames from "classnames";
import { useEffect, useRef, useState } from "react";
import styles from "@/components/copytext/index.module.scss";
import { writeTextToClipboard } from "@/modules/clipboard";

/** Props of {@link CopyText}. */
export interface CopyTextProps {
  /** Text shown and copied. */
  text: string;
  /** Accessible name and hover title of the control. */
  label: string;
  /** Word shown on hover after a successful copy. */
  copiedLabel: string;
  /** How long the copied state lasts, ms. */
  copiedMs: number;
  /** Called with the error when the clipboard refuses. */
  onFailed: (error: unknown) => void;
  className?: string;
}

/**
 * @param props - {@link CopyTextProps}.
 * @returns A text button; `data-copied` is set for `copiedMs` after a copy.
 */
export const CopyText = ({
  text,
  label,
  copiedLabel,
  copiedMs,
  onFailed,
  className,
}: CopyTextProps) => {
  const [copied, setCopied] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(
    () => () => {
      if (timer.current) clearTimeout(timer.current);
    },
    [],
  );
  const copy = async () => {
    try {
      await writeTextToClipboard(text);
      setCopied(true);
      if (timer.current) clearTimeout(timer.current);
      timer.current = setTimeout(() => setCopied(false), copiedMs);
    } catch (error) {
      onFailed(error);
    }
  };
  return (
    <button
      type={"button"}
      className={classnames(
        styles.copytext,
        "truncate",
        "selectable",
        className,
      )}
      title={copied ? copiedLabel : label}
      aria-label={label}
      data-copied={copied || undefined}
      onClick={copy}
    >
      {text}
    </button>
  );
};

export default CopyText;
