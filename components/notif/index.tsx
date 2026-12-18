"use client";
/**
 * @file Global notification (toast) stack.
 *
 * A shared component. Renders a fixed stack of toast
 * notifications handed in by the consumer, oldest-to-newest, with a per-type style
 * modifier for each and an optional external link or in-app button per entry. The component is
 * presentational and impersonal: it owns no routing, store access, timing or
 * suppression logic — the consumer decides which notifications exist, which are
 * visible, and whether the whole stack is hidden, and passes the ready-to-render
 * list plus a `hidden` flag in. The container is an `aria-live="polite"` region so
 * arriving toasts are announced without interrupting the user.
 *
 * Key dependencies: `classnames` and the component CSS module. It imports nothing
 * from the application — the entry shape below is declared here structurally, so a
 * consumer's own notification type satisfies it by having the right fields rather
 * than by being the same named type.
 */
import { useRef } from "react";
import classnames from "classnames";
import { LuCopy, LuExternalLink, LuX } from "react-icons/lu";
import Button, { COMPACT } from "@/components/button";
import FloatingScrollbar from "@/components/scrollbar";
import styles from "@/components/notif/index.module.scss";

/** Optional single call to action rendered at the end of a toast. */
export interface NotifEntryLink {
  /** Destination the link opens, in a new tab. */
  href: string;
  /** Visible link text. */
  label: string;
}

/** Optional in-app button rendered at the end of a toast; its press goes to `onCommand`. */
export interface NotifEntryCommand {
  /** Visible button text. */
  label: string;
}

/** Optional technical detail rendered folded under the message, with a button copying it. */
export interface NotifEntryDetail {
  /** The detail, verbatim; line breaks are kept. */
  text: string;
  /** The label that unfolds it. */
  label: string;
  /** The label of the copy button. */
  copyLabel: string;
}

/**
 * The fields this stack reads off one toast — the whole contract, declared
 * structurally so the component stays independent of where the toasts come from.
 */
export interface NotifEntry {
  /** Stable key for the rendered element; must be unique within the list. */
  id: string;
  /**
   * Semantic kind, appended to the modifier class as `_<type>`. Any string is
   * accepted; one with no matching class simply renders unmodified, since the
   * component never branches on particular values.
   */
  type: string;
  /** The text shown in the toast. */
  message: string;
  /** Drives the `_active` modifier, so a consumer can fade a toast out before removing it. */
  isVisible: boolean;
  /** Optional call to action; absent renders no link. */
  link?: NotifEntryLink;
  /** Optional in-app button; absent renders none. */
  command?: NotifEntryCommand;
  /** Optional technical detail, folded; absent renders none. */
  detail?: NotifEntryDetail;
}

/**
 * Props for the notification stack.
 */
interface NotifProps {
  /**
   * Notifications to render, already sliced and ordered by the consumer. Required;
   * an empty array renders an empty live region (the container still exists so the
   * next arrival is announced).
   *
   * Rendered oldest-to-newest in array order, so the newest appears as the
   * bottom-most row. Each entry contributes:
   * - `id` — React key; must be unique within the array;
   * - `message` — the text body, rendered as-is;
   * - `isVisible` — when truthy adds the `_active` modifier that fades the toast in;
   *   a falsy value leaves the toast mounted but styled as hidden, which is how the
   *   consumer plays the exit transition before removing the entry;
   * - `type` — appends a `_<type>` modifier class (info/success/warning/error…);
   *   a falsy type adds no modifier and the toast renders in its neutral style;
   * - `link` — optional `{ href, label }`; when present a trailing small button is
   *   rendered that opens `href` in a new tab without an opener. Absent or `null`
   *   renders none;
   * - `command` — optional `{ label }`; when present a trailing small button is rendered whose
   *   press calls `onCommand` with the entry's `id`;
   * - `detail` — optional `{ text, label, copyLabel }`; when present a folded block is rendered
   *   last: `label` unfolds `text`, and a `copyLabel` button writes `text` to the clipboard.
   */
  notifications: NotifEntry[];
  /** Called with the toast's `id` when its `command` button is pressed. */
  onCommand?: (id: string) => void;
  /**
   * Called with the toast's `id` when its close button is pressed. Absent: no toast carries a
   * close button.
   */
  onClose?: (id: string) => void;
  /** Label and hover hint of the close button; required for it to be drawn with `onClose`. */
  closeLabel?: string;
  /** Called with the toast's `id` when the pointer enters it (the consumer pauses its countdown). */
  onPointerIn?: (id: string) => void;
  /** Called with the toast's `id` when the pointer leaves it (the consumer resumes its countdown). */
  onPointerOut?: (id: string) => void;
  /**
   * When `true` the whole stack is suppressed and nothing is rendered — not even
   * the live region. The consumer owns the suppression rule (routes, request state,
   * a focused modal…). Defaults to `false`.
   */
  hidden?: boolean;
}

/**
 * Opens a toast's link in a new tab, with no opener and no referrer.
 *
 * @param href - The destination.
 * @returns Nothing.
 */
const openLink = (href: string): void => {
  window.open(href, "_blank", "noopener,noreferrer");
};

/**
 * Writes a toast's detail to the clipboard. A refusal (no permission, an insecure page) is logged
 * as an error, which the consumer's error reporting picks up.
 *
 * @param text - The detail.
 * @returns Nothing; the write settles in the background.
 */
const copyText = (text: string): void => {
  navigator.clipboard
    .writeText(text)
    .catch((error: unknown) =>
      console.error("Notif: copying the detail to the clipboard failed", error),
    );
};

/**
 * A toast's folded technical detail: its label, the text scrolling under the overlay bar,
 * and a button copying the text.
 *
 * @param props.detail - The detail to fold; see {@link NotifEntryDetail}.
 * @returns The `details` element.
 */
const NotifDetail = ({ detail }: { detail: NotifEntryDetail }) => {
  const textRef = useRef<HTMLPreElement>(null);
  return (
    <details className={styles.detail}>
      <summary className={styles.summary}>{detail.label}</summary>
      <pre ref={textRef} className={`${styles.text} selectable`}>
        {detail.text}
      </pre>
      <FloatingScrollbar scrollRef={textRef} axes={"vertical"} />
      <Button
        size={COMPACT}
        Icon={LuCopy}
        className={styles.action}
        onClick={() => copyText(detail.text)}
      >
        {detail.copyLabel}
      </Button>
    </details>
  );
};

/**
 * Renders the stacked global notifications passed in by the consumer.
 *
 * Performs no filtering, ordering, de-duplication or auto-dismissal: what it is
 * given is what it draws, in the order given. Dismissal timing and removal are the
 * consumer's responsibility; the stack only reports presses of the close button and the
 * pointer entering and leaving a toast.
 *
 * @param props - See {@link NotifProps}.
 * @returns The polite live region containing one element per notification, or
 *   `null` when `hidden` is `true`.
 */
const Notif = ({
  notifications,
  hidden = false,
  onCommand,
  onClose,
  closeLabel,
  onPointerIn,
  onPointerOut,
}: NotifProps) => {
  if (hidden) return null;
  return (
    <div aria-live={"polite"} aria-atomic={false} className={styles.notif}>
      {notifications.map((notification) => (
        <div
          key={notification.id}
          className={classnames(styles.toast, {
            [styles._active]: notification.isVisible,
            [styles[`_${notification.type}`]]: notification.type,
          })}
          onPointerEnter={() => onPointerIn?.(notification.id)}
          onPointerLeave={() => onPointerOut?.(notification.id)}
        >
          <span className={styles.message}>{notification.message}</span>
          {notification.link ? (
            <Button
              size={COMPACT}
              Icon={LuExternalLink}
              className={styles.action}
              onClick={() =>
                notification.link && openLink(notification.link.href)
              }
            >
              {notification.link.label}
            </Button>
          ) : null}
          {notification.command ? (
            <Button
              size={COMPACT}
              className={styles.action}
              onClick={() => onCommand?.(notification.id)}
            >
              {notification.command.label}
            </Button>
          ) : null}
          {onClose && closeLabel ? (
            <Button
              variant={"icon"}
              size={COMPACT}
              Icon={LuX}
              className={styles.close}
              aria-label={closeLabel}
              data-hint={closeLabel}
              onClick={() => onClose(notification.id)}
            />
          ) : null}
          {notification.detail ? (
            <NotifDetail detail={notification.detail} />
          ) : null}
        </div>
      ))}
    </div>
  );
};

export default Notif;
