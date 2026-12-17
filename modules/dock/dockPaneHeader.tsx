"use client";
/**
 * @file workstation/dock/dockPaneHeader — the one-pane-header-high drag bar atop every
 * dock panel box.
 *
 * The row is the pane's line of text, then the action row at the far end. No grip, no glyph and
 * no state mark: a pane header names the pane and nothing else, and the whole bar is the drag
 * handle — a pointer-down past a small threshold begins a drag, two quick presses minify,
 * a plain click does nothing. Hovering the bar says so in the status bar. The action row
 * swallows pointer events so using a control never starts a drag; it reads minify, close,
 * then the host's own `actions` (pop out or return), the order of the approved design.
 *
 * Key dependencies: React, the shared threshold-gesture primitive, the dock type
 * vocabulary, the dock CSS module.
 */
import classnames from "classnames";
import {
  useRef,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
} from "react";
import { LuX } from "react-icons/lu";
import { PaneFoldIcon } from "@/modules/dock/foldIcon";
import { useHoverHint } from "@/components/hoverHint";
import { PaneHeaderIconButton } from "@/components/paneHeaderIconButton";
import { armThresholdDrag } from "@/modules/dock/thresholdGesture";
import {
  PaneSegments,
  type PaneHeaderSegment,
} from "@/components/paneSegments";
import type { DockPaneCloseAction } from "@/modules/dock/types";
import styles from "@/modules/dock/chrome.module.scss";

/**
 * Props for {@link DockPaneHeader}.
 */
export interface DockPaneHeaderProps {
  /** Pointer travel (px) before a press on the header turns into a drag. */
  dragThreshold: number;
  /**
   * The pane's line of text, as separate facts. The header joins them with its own
   * separator; a caller never punctuates them itself.
   */
  title: PaneHeaderSegment[];
  /**
   * Right-aligned header actions for the pane. Which controls a pane gets is the
   * host's to decide and arrives already built — the dock knows no pane by name and
   * carries no flag saying which may be torn off. Rendered at the far end of the bar
   * inside a row that swallows pointer events, so using an action never starts a drag.
   * They come last in the row, after minify and close.
   */
  actions?: ReactNode;
  /**
   * Minifies the pane in place to an edge rail when provided. The dock owns this
   * action (it mutates the layout), so the button is rendered here rather than by
   * the host: it opens the action row. Omitted for panes that cannot be minified right now (e.g. a popped-out
   * pane), in which case no minify affordance is shown.
   */
  onMinify?: () => void;
  /** Max gap (ms) between two header presses that minifies the pane (`DockTuning.double`). */
  doublePressMs: number;
  /**
   * Close capability granted by the host, rendered after minify and before the host's own
   * actions. Omitted, the pane shows no close affordance at all.
   */
  close?: DockPaneCloseAction;
  /** Accessible/tooltip label for the minify button. */
  minifyLabel: string;
  /**
   * Status-bar hover-hint for the minify button, explaining minify-to-rail and
   * how to restore. Required and supplied by the consumer; forwarded to the
   * minify button, which emits no native tooltip.
   */
  minifyHint: string;
  /**
   * Status-bar hover-hint for the title, explaining this is the pane and its
   * header can be dragged to rearrange the workspace. Passed by the consumer.
   */
  titleHint?: string;
  /**
   * Status-bar hover-hint for the bar itself, explaining drag-to-move (and
   * double-click-to-minify). Passed by the consumer.
   */
  dragHint?: string;
  /** Starts a drag; absent when the pane is not movable. */
  onDragStart?: (clientX: number, clientY: number) => void;
  /**
   * The mark drawn before the name when the pane cannot be dragged. Supplied by the
   * host; with none, nothing is drawn. Ignored while the pane is draggable.
   */
  pin?: ReactNode;
  /**
   * Holds the action row VISIBLE instead of revealing it on hover. Raised while the pane
   * carries a note pointing at these controls: a note with an arrow to something that is
   * not drawn points at nothing, and the reader would have to find by accident the very
   * control the note exists to show them.
   */
  revealed?: boolean;
  /**
   * Called when any control in the action row is pressed. The dock uses it to retire this
   * pane's note: once the reader has reached for a control, the arrow pointing them at it
   * has done its work, and leaving it up would go on telling somebody something they have
   * already done.
   */
  onActionUsed?: () => void;
}

/**
 * Compact drag-handle header for a dock panel box.
 *
 * Pointer-down on the bar (outside the action row) arms a threshold drag; a plain
 * click never drags, and two quick presses minify. The action row stops propagation
 * so using a control never starts a drag or triggers the minify.
 *
 * @param props - {@link DockPaneHeaderProps}.
 * @returns The header element.
 */
export const DockPaneHeader = ({
  dragThreshold,
  revealed,
  onActionUsed,
  title,
  actions,
  close,
  onMinify,
  doublePressMs,
  minifyLabel,
  minifyHint,
  titleHint,
  dragHint,
  onDragStart,
  pin,
}: DockPaneHeaderProps) => {
  /** Timestamp of the last header press, for manual double-click detection. */
  const lastPointerDownRef = useRef(0);
  const titleHintHandlers = useHoverHint(titleHint);
  const dragHintHandlers = useHoverHint(onDragStart ? dragHint : undefined);
  const handlePointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (event.button !== 0) return;
    // Manual double-click detection: the header preventDefault()s pointer-down to
    // own the drag, which suppresses the native dblclick event — so we detect two
    // quick presses ourselves and minify instead of starting a drag. The return
    // gesture is not its mirror: a minified pane restores on a SINGLE click of its
    // rail (`dockPaneRail`), since a rail has nothing else a click could mean.
    const now = event.timeStamp;
    if (onMinify && now - lastPointerDownRef.current < doublePressMs) {
      lastPointerDownRef.current = 0;
      event.preventDefault();
      onMinify();
      return;
    }
    lastPointerDownRef.current = now;
    event.preventDefault();
    // Deferring the drag past a small threshold keeps click and double-click
    // reliable: raised on the bare pointer-down, the drag's full-bleed shield (which
    // mounts a frame later) would miss a quick pointer-up and then swallow the second
    // press so double-click-to-minify never fires. A single-shot arm (no `onMove`)
    // hands off to the shield after start.
    if (onDragStart)
      armThresholdDrag(event, {
        threshold: dragThreshold,
        onStart: (clientX, clientY) => {
          // A PRESS THAT BECAME A DRAG IS NOT HALF OF A DOUBLE-CLICK. Left standing, its
          // timestamp made the NEXT press within the double-click window minify the pane
          // instead of picking it up — so a reader who moved a pane and reached for it
          // again straight away found it folded to a rail rather than in their hand.
          lastPointerDownRef.current = 0;
          onDragStart(clientX, clientY);
        },
      });
  };
  return (
    // The whole bar is the grab/minify surface, title included. The action row stops
    // propagation so it keeps its own behaviour and never starts a panel drag. `data-pane-header` names the bar for the end-to-end
    // suite, which finds it by this attribute rather than by a class name.
    <div
      data-pane-header={true}
      className={classnames(styles.paneHeader, {
        [styles._revealed]: revealed,
        [styles._pinned]: !onDragStart,
      })}
      onPointerDown={handlePointerDown}
      {...dragHintHandlers}
    >
      {!onDragStart && pin ? (
        <span className={styles.panePin} aria-hidden={true}>
          {pin}
        </span>
      ) : null}
      {/* NO GLYPH BEFORE THE NAME, and NO STATE MARK AFTER IT. The name says which pane
          this is; a picture of the same fact ahead of it pushed the words off the vertical
          every other pane's words stand on, and a dot behind it told the pane's condition
          in a second, quieter voice where the reader was not looking. The condition is
          told in the pane's own body, in the status bar and on the card the case was
          opened from. */}
      <PaneSegments
        className={styles.paneTitle}
        data-pane-title={true}
        segments={title}
        {...titleHintHandlers}
      />
      {actions || onMinify || close ? (
        <div
          className={styles.paneActions}
          // Own pointer/click/dblclick here so header controls never start a panel
          // drag nor trigger the double-click minify.
          onPointerDown={(event) => event.stopPropagation()}
          onClick={(event) => {
            event.stopPropagation();
            onActionUsed?.();
          }}
          onDoubleClick={(event) => event.stopPropagation()}
        >
          {onMinify ? (
            <PaneHeaderIconButton
              icon={<PaneFoldIcon />}
              label={minifyLabel}
              hint={minifyHint}
              onClick={onMinify}
            />
          ) : null}
          {close ? (
            <PaneHeaderIconButton
              icon={<LuX />}
              label={close.label}
              hint={close.hint}
              onClick={close.onClose}
            />
          ) : null}
          {actions ? (
            <span className={styles.paneHostActions}>{actions}</span>
          ) : null}
        </div>
      ) : null}
    </div>
  );
};

export default DockPaneHeader;
