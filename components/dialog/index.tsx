"use client";
/**
 * @file Dialog: a centred panel over a dimmed, blurred workspace, for a question the reader answers
 * before going on.
 *
 * Impersonal: content, an optional header and footer and the panel's class come from the caller.
 * The header stands above the scrolling body and the footer below it, so the body's scroll casts
 * fall where content is cut; a dialog with neither is one scrolling body. Everything outside is
 * made `inert` while it is open (out of the tab order and the accessibility tree), the page does
 * not scroll behind it, and it fades and rises in and out. Escape and a press outside close it
 * through `onClose` unless `dismissible` is off (a question that must be answered).
 *
 * Built on `@floating-ui/react` (overlay, focus trap, dismissal, dialog role); stays mounted while
 * it leaves through {@link usePresence}, so the stylesheet's exit motion alone sets how long that
 * takes. Presses inside never reach the page under it.
 */
import {
  FloatingFocusManager,
  FloatingNode,
  FloatingOverlay,
  FloatingPortal,
  FloatingTree,
  useDismiss,
  useFloating,
  useFloatingNodeId,
  useFloatingParentNodeId,
  useInteractions,
  useMergeRefs,
  useRole,
} from "@floating-ui/react";
import classnames from "classnames";
import type { HTMLAttributes, ReactNode } from "react";
import { usePresence } from "@/components/presence";
import Scroller from "@/components/scroller";
import styles from "@/components/dialog/index.module.scss";

/** Props of {@link Dialog}; other attributes (an `aria-label`, `data-*`) land on the panel. */
export interface DialogProps extends Omit<
  HTMLAttributes<HTMLDivElement>,
  "title"
> {
  /** Whether the dialog is shown. */
  open: boolean;
  /** Called when Escape or a press outside asks it to close. */
  onClose: () => void;
  /** Whether Escape and a press outside close it; `true` by default. */
  dismissible?: boolean;
  /** Body content; it scrolls. */
  children: ReactNode;
  /** Content held above the body. */
  header?: ReactNode;
  /** Content held below the body. */
  footer?: ReactNode;
  /** The panel's class (its width, its inset). */
  className?: string;
}

/** Stops a pointer or mouse event at the dialog, so nothing underneath reacts to it. */
const keepEventHere = (event: { stopPropagation: () => void }) =>
  event.stopPropagation();

/** Handlers that stop every press at the overlay. */
const PRESS_FENCE = Object.fromEntries(
  [
    "onClick",
    "onDoubleClick",
    "onMouseDown",
    "onMouseUp",
    "onPointerDown",
    "onPointerUp",
    "onTouchStart",
    "onTouchEnd",
  ].map((handler) => [handler, keepEventHere]),
);

/**
 * The dialog inside a floating tree.
 *
 * @param props - See {@link DialogProps}.
 * @returns The overlay and panel while mounted (open or closing), otherwise nothing.
 */
const DialogInTree = ({
  open,
  onClose,
  dismissible = true,
  children,
  header,
  footer,
  className,
  ...panelAttributes
}: DialogProps) => {
  const nodeId = useFloatingNodeId();
  const { refs, context } = useFloating({
    nodeId,
    open,
    onOpenChange: (stayOpen) => !stayOpen && onClose(),
  });
  const { getFloatingProps } = useInteractions([
    useDismiss(context, {
      enabled: dismissible,
      outsidePressEvent: "mousedown",
    }),
    useRole(context, { role: "dialog" }),
  ]);
  const presence = usePresence<HTMLDivElement>(open);
  const panelRef = useMergeRefs([refs.setFloating, presence.ref]);
  if (!presence.mounted) return null;
  const status = presence.exiting ? "close" : "open";
  return (
    <FloatingNode id={nodeId}>
      <FloatingPortal>
        <FloatingOverlay
          className={styles.overlay}
          data-status={status}
          lockScroll
          {...PRESS_FENCE}
        >
          <FloatingFocusManager context={context} modal outsideElementsInert>
            <div
              ref={panelRef}
              className={classnames(styles.panel, className)}
              data-status={status}
              aria-modal={true}
              {...getFloatingProps(panelAttributes)}
            >
              {header && <div className={styles.header}>{header}</div>}
              <Scroller className={styles.body} casts>
                {children}
              </Scroller>
              {footer && <div className={styles.footer}>{footer}</div>}
            </div>
          </FloatingFocusManager>
        </FloatingOverlay>
      </FloatingPortal>
    </FloatingNode>
  );
};

/**
 * Renders a dialog; opens a floating tree of its own unless it already sits in one.
 *
 * @param props - See {@link DialogProps}.
 * @returns The dialog while mounted.
 */
export const Dialog = (props: DialogProps) =>
  useFloatingParentNodeId() === null ? (
    <FloatingTree>
      <DialogInTree {...props} />
    </FloatingTree>
  ) : (
    <DialogInTree {...props} />
  );

export default Dialog;
