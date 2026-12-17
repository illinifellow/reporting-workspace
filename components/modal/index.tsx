"use client";
/**
 * @file Shared modal dialog.
 *
 * Draws any content in a centred panel over a dimmed, blurred scrim, lifted above the rest of
 * the interface through a portal. Built on `@floating-ui/react`, so it gets a focus trap, focus
 * return, scroll lock, Escape-to-close and scrim-press-to-close from the same primitives the
 * popovers use.
 *
 * The panel is a frame around a scrolling body, with an optional still slot above and below
 * it. The body is a pane like any other and draws the two edge casts: under its top edge once
 * content has passed above it, over its bottom edge while content remains below; under the
 * header and over the footer when those slots are filled.
 *
 * Depends on `@floating-ui/react`, `classnames`, {@link usePresence}, {@link Scroller} and the
 * modal stylesheet.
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
import styles from "@/components/modal/index.module.scss";

/** Props of {@link Modal}; other attributes (`aria-label`, `data-*`) land on the panel. */
export interface ModalProps extends Omit<
  HTMLAttributes<HTMLDivElement>,
  "title"
> {
  /** Whether the modal is open. The consumer owns this state. */
  open: boolean;
  /** Asks for a close on Escape or a press on the scrim; the consumer turns `open` off. */
  onClose: () => void;
  /** Whether Escape and a press on the scrim close it; `true` by default. */
  dismissible?: boolean;
  /** Content of the scrolling body. */
  children: ReactNode;
  /** Optional chrome held still above the body; without it the body reaches the panel top. */
  header?: ReactNode;
  /** Optional chrome held still below the body; without it the body reaches the panel floor. */
  footer?: ReactNode;
  /** Optional extra class merged onto the panel (its width through `--modalWidth`, its inset). */
  className?: string;
}

/**
 * Stops an event at the modal's boundary.
 *
 * `FloatingPortal` moves the DOM out of the consumer's subtree, but React still bubbles events
 * through the component tree, so without this a press inside the modal (or on its scrim) reaches
 * the handlers of whatever rendered it: a clickable consumer would read pressing Cancel as a
 * press on itself. The whole set is stopped, pointer, touch, keyboard, context menu and focus,
 * because the workspace binds shortcuts and typing inside a modal must not reach them.
 * Dismissal is unaffected: floating-ui listens on the document in the capture phase.
 *
 * @param event - Any event from inside the modal or its scrim; only `stopPropagation` is used.
 */
const containEvent = (event: { stopPropagation: () => void }) =>
  event.stopPropagation();

/** The containment handlers spread on the scrim, one per contained event. */
const EVENT_BOUNDARY = Object.fromEntries(
  [
    "onClick",
    "onDoubleClick",
    "onMouseDown",
    "onMouseUp",
    "onPointerDown",
    "onPointerUp",
    "onTouchStart",
    "onTouchEnd",
    "onContextMenu",
    "onKeyDown",
    "onKeyUp",
    "onFocus",
  ].map((handler) => [handler, containEvent]),
);

/**
 * The modal as a node of a floating tree.
 *
 * The panel is a flex column that never scrolls: `header` and `footer` stand still while the
 * content between them moves, and an unfilled slot renders nothing. The body is a casting
 * {@link Scroller} with no padding of its own, so its casts run the panel's full width; the inset
 * lives on the content box inside it.
 *
 * `FloatingFocusManager` runs modal with `outsideElementsInert`, so everything outside is made
 * `inert` (out of the tab order and the accessibility tree) rather than guarded by focus spans
 * that hand focus back a frame late. {@link usePresence} keeps the panel mounted through its
 * exit motion and the status lands on `data-status` for the stylesheet.
 *
 * @param props - See {@link ModalProps}.
 * @returns The portalled scrim and panel while mounted (open or closing), otherwise `null`.
 */
const ModalNode = ({
  open,
  onClose,
  dismissible = true,
  children,
  header,
  footer,
  className,
  ...panelAttributes
}: ModalProps) => {
  /** This modal's identity in the tree, so a floater opened inside it registers as its child. */
  const nodeId = useFloatingNodeId();
  const { refs, context } = useFloating({
    nodeId,
    open,
    onOpenChange: (nextOpen) => {
      if (!nextOpen) onClose();
    },
  });
  /** Escape and a press on the scrim both close, unless the question must be answered. */
  const dismiss = useDismiss(context, {
    enabled: dismissible,
    outsidePressEvent: "mousedown",
  });
  /** Gives the panel `role="dialog"`. */
  const role = useRole(context, { role: "dialog" });
  const { getFloatingProps } = useInteractions([dismiss, role]);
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
          {...EVENT_BOUNDARY}
        >
          <FloatingFocusManager context={context} modal outsideElementsInert>
            <div
              ref={panelRef}
              className={classnames(styles.modal, className)}
              data-status={status}
              aria-modal={true}
              {...getFloatingProps(panelAttributes)}
            >
              {/* The head stands above the scroller and the foot below it, both outside, so
                  each cast falls on the edge where content is cut: the top one under the
                  header, the bottom one over the footer. */}
              {header ? <div className={styles.head}>{header}</div> : null}
              <Scroller className={styles.body} casts>
                <div className={styles.content}>{children}</div>
              </Scroller>
              {footer ? <div className={styles.foot}>{footer}</div> : null}
            </div>
          </FloatingFocusManager>
        </FloatingOverlay>
      </FloatingPortal>
    </FloatingNode>
  );
};

/**
 * Renders a centred, accessible modal; opens a floating tree of its own when nothing above it
 * has one, and joins the existing tree otherwise. The tree scopes dismissal across portalled
 * siblings (Escape closes the innermost surface, a press inside a child floater is not a press
 * outside the modal); the event boundary is what keeps React events from the consumer.
 *
 * @param props - See {@link ModalProps}.
 * @returns The modal while mounted, otherwise `null`; safe to render unconditionally.
 */
export const Modal = (props: ModalProps) =>
  useFloatingParentNodeId() === null ? (
    <FloatingTree>
      <ModalNode {...props} />
    </FloatingTree>
  ) : (
    <ModalNode {...props} />
  );

export default Modal;
