/**
 * @file Scroller: a scrolling box that carries the floating scrollbar.
 *
 * Every scrolling area of the app is one of these (or wires {@link FloatingScrollbar} itself when
 * it must own the element). It renders a `div` with the caller's class and attributes, puts the
 * floating scrollbar in as its last child, and, with `casts`, composes the global `paneScrollArea`
 * so the box draws its top and bottom scroll casts and claims the pane's scroll timeline. The
 * overflow itself stays in the caller's stylesheet: only the caller knows which axis scrolls.
 */
import classnames from "classnames";
import { useRef, type HTMLAttributes, type RefObject } from "react";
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
  className,
  children,
  ...boxAttributes
}: ScrollerProps) => {
  const innerRef = useRef<HTMLDivElement>(null);
  const scrollRef = boxRef ?? innerRef;
  return (
    <div
      ref={scrollRef}
      className={classnames(className, { paneScrollArea: casts })}
      {...boxAttributes}
    >
      {children}
      <FloatingScrollbar scrollRef={scrollRef} axes={axes} />
    </div>
  );
};

export default Scroller;
