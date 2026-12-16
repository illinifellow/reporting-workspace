/**
 * @file Scroller: a scrolling box that carries the floating scrollbar.
 *
 * Every scrolling area of the app is one of these (or wires {@link FloatingScrollbar} itself when
 * it must own the element). It renders a `div` with the caller's class and attributes, puts the
 * floating scrollbar in as its last child, and, with `casts`, composes the global `paneScrollArea`
 * so the box draws its top and bottom scroll casts and claims the pane's scroll timeline. The
 * overflow itself stays in the caller's stylesheet: only the caller knows which axis scrolls.
 *
 * With `onReachEnd`, an empty marker after the children is watched by an IntersectionObserver whose
 * root is the box: the callback runs when the marker comes within `reachEndMargin` of the box's
 * visible end. The observer re-arms whenever the callback changes, and reports at once if the
 * marker is already that close, so a caller that passes a new callback when its content grows hears
 * again while the end stays in reach (a short list keeps loading until it fills the box).
 */
import classnames from "classnames";
import { useEffect, useRef, type HTMLAttributes, type RefObject } from "react";
import FloatingScrollbar from "@/components/scrollbar";
import type { ScrollbarAxes } from "@/components/scrollbar/engine";

/** Props of {@link Scroller}: the attributes of a `div`, plus the scrolling options. */
export interface ScrollerProps extends HTMLAttributes<HTMLDivElement> {
  /** Axes that get a thumb; `vertical` by default. */
  axes?: ScrollbarAxes;
  /** Draws the scroll casts and claims the pane scroll timeline; one box per pane at most. */
  casts?: boolean;
  /** The caller's own ref to the box, when it needs the element; an inner ref otherwise. */
  boxRef?: RefObject<HTMLDivElement>;
  /** Called when the content's end comes within `reachEndMargin` of the box's visible end. */
  onReachEnd?: () => void;
  /** How far beyond the visible end the end counts as reached, px; 0 by default. */
  reachEndMargin?: number;
}

/**
 * Renders a scrolling box with its floating scrollbar.
 *
 * @param props - See {@link ScrollerProps}; every other prop lands on the `div`.
 * @returns The box, its children, then the scrollbar layer.
 */
export const Scroller = ({
  axes = "vertical",
  casts = false,
  boxRef,
  onReachEnd,
  reachEndMargin = 0,
  className,
  children,
  ...boxAttributes
}: ScrollerProps) => {
  const innerRef = useRef<HTMLDivElement>(null);
  const endRef = useRef<HTMLSpanElement>(null);
  const scrollRef = boxRef ?? innerRef;
  useEffect(() => {
    const box = scrollRef.current;
    const end = endRef.current;
    if (!onReachEnd || !box || !end) return;
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (entry.isIntersecting) onReachEnd();
      },
      { root: box, rootMargin: `0px 0px ${reachEndMargin}px 0px` },
    );
    observer.observe(end);
    return () => observer.disconnect();
  }, [onReachEnd, reachEndMargin, scrollRef]);
  return (
    <div
      ref={scrollRef}
      className={classnames(className, { paneScrollArea: casts })}
      {...boxAttributes}
    >
      {children}
      {onReachEnd ? (
        <span ref={endRef} aria-hidden={"true"} data-scroller-end />
      ) : null}
      <FloatingScrollbar scrollRef={scrollRef} axes={axes} />
    </div>
  );
};

export default Scroller;
