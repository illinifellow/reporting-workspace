"use client";
/**
 * @file workstation/dock/dockPaneRail — the collapsed (minified) form of a dock
 * pane: a thin, full-height VERTICAL rail rendered IN PLACE, over the pane's own
 * now-thin slot, while the pane's content box stays mounted but hidden (so restoring
 * never reloads an embedded iframe).
 *
 * A rail is, in effect, the pane's header rotated into a vertical strip. It carries no
 * pane controls (no pop-out, no reload while minified) — only the pane title (reading
 * bottom-to-top), led on a pane that cannot be dragged by the host's own pin mark, the
 * two turned together as one line, with a small expand cue above them. The
 * rail is a real drag SOURCE (grab it to move the pane straight out of the rail) AND,
 * from the drag layer's side, a real drop TARGET (dropping a pane onto a rail restores
 * it and docks the pane beside it). A plain CLICK anywhere on the rail restores the
 * pane — a drag only begins once the pointer travels past the threshold, so a click
 * that never moves always expands. The whole rail hovers.
 *
 * Key dependencies: React, react-icons (expand glyph), the shared threshold-gesture
 * primitive, the dock CSS module.
 */
import classnames from "classnames";
import {
  forwardRef,
  type CSSProperties,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
  type Ref,
} from "react";
import { useDwellHint } from "@/components/dwellhint";
import { PaneUnfoldIcon } from "@/modules/dock/foldIcon";
import { armThresholdDrag } from "@/modules/dock/thresholdGesture";
import styles from "@/modules/dock/chrome.module.scss";

/**
 * Props for {@link DockPaneRail}.
 */
export interface DockPaneRailProps {
  /** Pointer travel (px) before a press on the rail turns into a drag. */
  dragThreshold: number;
  /** Pane title shown along the rail (reads bottom-to-top). */
  title: string;
  /** Absolute position/size of the rail, matching its measured slot rect. */
  style: CSSProperties;
  /** Restores the pane to its exact former place and size. */
  onRestore: () => void;
  /** Accessible label for the restore affordance. */
  restoreLabel: string;
  /**
   * Status-bar hover-hint for the restore (expand) cue, explaining it restores
   * the pane to its place. Passed by the consumer.
   */
  restoreHint?: string;
  /**
   * Starts a drag of the railed pane, so a collapsed pane can be dragged straight out of
   * its rail. Absent when the pane is not movable.
   */
  onDragStart?: (clientX: number, clientY: number) => void;
  /**
   * The mark drawn before the name when the pane cannot be dragged. Supplied by the
   * host; with none, nothing is drawn. Ignored while the pane is draggable.
   */
  pin?: ReactNode;
  /**
   * Status-bar hover-hint for the whole rail, explaining click-to-restore and
   * drag-to-move. Passed by the consumer.
   */
  railHint?: string;
  /** Pulses the rail's background: the pane changed since the reader last had it open. */
  attention?: boolean;
  /** The pane's look variant (`flush`: no plate), as on its box. */
  variant?: string;
}

/**
 * A single collapsed-pane rail, absolutely positioned over its slot.
 *
 * Pointer-down arms a threshold drag WITHOUT preventing the default, so a press that
 * never crosses the movement threshold is a plain click (pointer-down and -up on the
 * same element) that fires the rail's `onClick` and restores the pane; a press that
 * DOES cross the threshold begins the drag (the pointer-up then lands on the drag
 * shield, so no click fires and the rail is not spuriously restored).
 *
 * @param props - {@link DockPaneRailProps}.
 * @returns The rail element.
 */
export const DockPaneRail = forwardRef(function DockPaneRail(
  {
    dragThreshold,
    title,
    style,
    onRestore,
    restoreLabel,
    restoreHint,
    onDragStart,
    pin,
    railHint,
    attention = false,
    variant,
  }: DockPaneRailProps,
  // The rail's element, for the dock to move it by hand with the pane boxes while a seam is
  // dragged, when no render runs (React 18 passes a ref through `forwardRef`).
  ref: Ref<HTMLDivElement>,
) {
  const railHintHandlers = useDwellHint(railHint);
  const restoreHintHandlers = useDwellHint(restoreHint);
  const handlePointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (event.button !== 0) return;
    if (onDragStart)
      armThresholdDrag(event, {
        threshold: dragThreshold,
        onStart: onDragStart,
      });
  };
  return (
    <div
      ref={ref}
      data-pane-rail={true}
      data-variant={variant}
      className={classnames(styles.railBox, {
        [styles._pinned]: !onDragStart,
        [styles._attention]: attention,
      })}
      style={style}
      onPointerDown={handlePointerDown}
      onClick={onRestore}
      {...railHintHandlers}
    >
      <div className={styles.railTitle}>
        <button
          type={"button"}
          className={styles.railExpandCue}
          aria-label={restoreLabel}
          // Redundant with the whole-rail click, but keeps the cue keyboard-focusable and
          // labelled; stop propagation so it does not also fire the rail's onClick.
          onClick={(event) => {
            event.stopPropagation();
            onRestore();
          }}
          {...restoreHintHandlers}
        >
          <PaneUnfoldIcon />
        </button>
        {/* ONE ROTATED LINE: a pinned pane's mark and the name inside the same turned box,
            so the mark leads the name along the rail exactly as it leads the title on a
            header. A movable pane shows no mark: the whole rail is what is grabbed. */}
        <span className={styles.line} data-rail-line={true}>
          {!onDragStart && pin ? (
            <span className={styles.panePin} aria-hidden={true}>
              {pin}
            </span>
          ) : null}
          <span className={styles.railTitleText} data-rail-title={true}>
            {title}
          </span>
        </span>
      </div>
    </div>
  );
});

export default DockPaneRail;
