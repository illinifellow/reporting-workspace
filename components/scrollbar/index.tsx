/**
 * @file FloatingScrollbar: the one scrollbar of the app, drawn over a scroll box in the manner of
 * macOS.
 *
 * Put it as the last child of a scrolling `div` (or beside a `<textarea>` inside a positioned
 * host): it hides the box's native bar and draws translucent thumbs that appear while the box
 * scrolls and fade when it rests. It knows nothing about what scrolls; the caller hands in its own
 * scroll ref and, if needed, a `className`.
 *
 * The work is done by {@link useFloatingScrollbar}; this file renders the layer (a zero-size box out
 * of flow, a stage moved over the client area, a rail and a grip per axis) so showing a thumb never
 * shifts the content. The layer is `aria-hidden`: keyboard, wheel and trackpad scrolling stay the
 * box's own.
 */
import classnames from "classnames";
import { useRef, type RefObject } from "react";
import {
  useFloatingScrollbar,
  type ScrollbarAxes,
} from "@/components/scrollbar/engine";
import styles from "@/components/scrollbar/index.module.scss";

/** Milliseconds after the last scroll before the thumbs fade, the macOS feel. */
const DEFAULT_FADE_DELAY = 900;

/** Props of {@link FloatingScrollbar}. */
export interface FloatingScrollbarProps {
  /** Ref of the scroll box the scrollbar decorates; must be attached by the time it mounts. */
  scrollRef: RefObject<HTMLElement | null>;
  /** Axes that get a thumb; `both` by default (an axis that cannot scroll never shows one). */
  axes?: ScrollbarAxes;
  /** Extra class on the layer, for a call site that tunes its stacking or position hooks. */
  className?: string;
  /** Milliseconds after the last scroll before the thumbs fade; 900 by default. */
  fadeDelay?: number;
}

/**
 * Renders the floating thumbs of a scroll box.
 *
 * @param props - See {@link FloatingScrollbarProps}.
 * @returns The decorative layer; nothing in it reaches the accessibility tree.
 * @throws When `scrollRef` is not attached as the component mounts.
 */
export const FloatingScrollbar = ({
  scrollRef,
  axes = "both",
  className,
  fadeDelay = DEFAULT_FADE_DELAY,
}: FloatingScrollbarProps) => {
  const layerRef = useRef<HTMLDivElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const verticalRailRef = useRef<HTMLDivElement>(null);
  const verticalGripRef = useRef<HTMLDivElement>(null);
  const horizontalRailRef = useRef<HTMLDivElement>(null);
  const horizontalGripRef = useRef<HTMLDivElement>(null);
  useFloatingScrollbar({
    scrollBoxRef: scrollRef,
    layerRef,
    stageRef,
    verticalRailRef,
    verticalGripRef,
    horizontalRailRef,
    horizontalGripRef,
    axes,
    fadeDelay,
  });
  return (
    <div
      ref={layerRef}
      className={classnames(styles.scrollbar, className)}
      aria-hidden={true}
    >
      <div ref={stageRef} className={styles.stage}>
        {axes !== "horizontal" && (
          <div
            ref={verticalRailRef}
            className={classnames(styles.rail, styles._axisY)}
          >
            <div
              ref={verticalGripRef}
              className={classnames(styles.grip, styles._axisY)}
            />
          </div>
        )}
        {axes !== "vertical" && (
          <div
            ref={horizontalRailRef}
            className={classnames(styles.rail, styles._axisX)}
          >
            <div
              ref={horizontalGripRef}
              className={classnames(styles.grip, styles._axisX)}
            />
          </div>
        )}
      </div>
    </div>
  );
};

export default FloatingScrollbar;
