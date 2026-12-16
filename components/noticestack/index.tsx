"use client";
/**
 * @file NoticeStack: the toasts of the workstation, stacked in its top-right corner.
 *
 * Impersonal: it draws the notices it is given and reports a press on a notice's button; what a
 * notice says, how long it stays and what its button does belong to the caller. A notice is an
 * opaque plate in its kind's colour (neutral, info, success, warning, error) with its message and,
 * when given, a link, one button and a "details" fold holding text with a copy button. A notice
 * marked not `shown` fades out in place. The stack lets the pointer through everywhere except on a
 * shown notice, and announces new notices politely to screen readers.
 */
import classnames from "classnames";
import { useRef } from "react";
import FloatingScrollbar from "@/components/scrollbar";
import styles from "@/components/noticestack/index.module.scss";

/** One notice as the stack draws it. */
export interface StackedNotice {
  /** Stable key. */
  id: string;
  /** Plate colour: `neutral`, `info`, `success`, `warning` or `error`. */
  kind: string;
  /** The sentence. */
  message: string;
  /** `false` while it fades out. */
  shown: boolean;
  /** A link opened in a new tab. */
  link?: { href: string; label: string };
  /** One button; pressing it calls `onButton` with the notice's id. */
  button?: { label: string };
  /** Text behind a fold, with a button copying it. */
  detail?: { text: string; label: string; copyLabel: string };
}

/** Props of {@link NoticeStack}. */
export interface NoticeStackProps {
  /** Notices, oldest first. */
  notices: readonly StackedNotice[];
  /** A notice's button was pressed. */
  onButton?: (id: string) => void;
}

/**
 * The fold with a notice's detail text and its copy button.
 *
 * @param props.detail - The text, the fold's label and the copy button's label.
 * @returns The fold.
 */
const DetailFold = ({
  detail,
}: {
  detail: NonNullable<StackedNotice["detail"]>;
}) => {
  const textRef = useRef<HTMLPreElement>(null);
  return (
    <details className={styles.detail}>
      <summary className={styles.summary}>{detail.label}</summary>
      <pre ref={textRef} className={`${styles.text} selectable`}>
        {detail.text}
      </pre>
      <FloatingScrollbar scrollRef={textRef} axes={"vertical"} />
      <button
        type={"button"}
        className={styles.action}
        onClick={() =>
          navigator.clipboard
            .writeText(detail.text)
            .catch((error: unknown) =>
              console.error("NoticeStack: copying the detail failed", error),
            )
        }
      >
        {detail.copyLabel}
      </button>
    </details>
  );
};

/**
 * Renders the stack.
 *
 * @param props - See {@link NoticeStackProps}.
 * @returns The stack, empty when there are no notices.
 */
export const NoticeStack = ({ notices, onButton }: NoticeStackProps) => (
  <div className={styles.stack} aria-live={"polite"} aria-atomic={false}>
    {notices.map(({ id, kind, message, shown, link, button, detail }) => (
      <div
        key={id}
        className={classnames(styles.notice, { [styles._shown]: shown })}
        data-kind={kind}
      >
        <span className={styles.message}>{message}</span>
        {link && (
          <a
            className={styles.action}
            href={link.href}
            target={"_blank"}
            rel={"noopener noreferrer"}
          >
            {link.label}
          </a>
        )}
        {button && (
          <button
            type={"button"}
            className={styles.action}
            onClick={() => onButton?.(id)}
          >
            {button.label}
          </button>
        )}
        {detail && <DetailFold detail={detail} />}
      </div>
    ))}
  </div>
);

export default NoticeStack;
