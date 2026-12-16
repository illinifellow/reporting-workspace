/**
 * @file `useFloatingScrollbar`: turns an existing scroll box into a floating-scrollbar surface.
 *
 * Part of the floating scrollbar (`components/scrollbar`). The box keeps scrolling natively; the
 * hook marks it so the global stylesheet hides its own bar, then draws thumbs out of flow over it,
 * shows them while the box scrolls and fades them when it rests. Everything runs on refs and
 * element sizes, so React never re-renders per scroll.
 *
 * A hook rather than a wrapper element: the app's scrollers sit deep in components with layouts of
 * their own, so the caller keeps its box and drops the thumb layer in as its last child (or, for a
 * `<textarea>`, beside it in a positioned host).
 *
 * The arithmetic lives in `placement`, the show/hide timing in `presence`, the frame batching in
 * `frames`; this file reads, writes and wires events. Listens to scroll and input, watches size
 * (ResizeObserver) and children (MutationObserver), drags with pointer capture. An axis without
 * overflow gets no thumb; unmount removes every listener and observer, withdraws the booked frame
 * work and gives the box its native bar back.
 */
import { RefObject, useEffect } from "react";
import {
  bookFramePass,
  withdrawFramePass,
  type FramePass,
} from "@/components/scrollbar/frames";
import {
  placeThumb,
  scrollPositionForThumb,
  type ThumbPlacement,
} from "@/components/scrollbar/placement";
import { createThumbPresence } from "@/components/scrollbar/presence";

/** Which axes get a thumb. */
export type ScrollbarAxes = "both" | "vertical" | "horizontal";

/** Elements the hook connects; every ref must be attached when the effect runs. */
export interface FloatingScrollbarElements {
  /** The box that scrolls; its native bar is hidden while the hook is mounted. */
  scrollBoxRef: RefObject<HTMLElement | null>;
  /** The zero-size layer root placed inside (or beside) the box. */
  layerRef: RefObject<HTMLElement | null>;
  /** The layer moved over the box's client area; the rails live in it. */
  stageRef: RefObject<HTMLElement | null>;
  /** Vertical rail: pointer target for hover and paging. */
  verticalRailRef: RefObject<HTMLElement | null>;
  /** Vertical thumb: the drag handle. */
  verticalGripRef: RefObject<HTMLElement | null>;
  /** Horizontal rail. */
  horizontalRailRef: RefObject<HTMLElement | null>;
  /** Horizontal thumb. */
  horizontalGripRef: RefObject<HTMLElement | null>;
  /** Axes to manage. */
  axes: ScrollbarAxes;
  /** Milliseconds after the last scroll before the thumbs fade. */
  fadeDelay: number;
}

/** Attribute set on the scroll box; the global stylesheet hides the native bar of every box carrying it. */
export const FLOATING_SCROLLBAR_ATTRIBUTE = "data-floating-scrollbar";
/** Layer class while the thumbs are shown. */
const SHOWN_CLASS = "_shown";
/** Layer class while a thumb is dragged. */
const GRABBED_CLASS = "_grabbed";
/** Share of the visible length scrolled by a press on the rail beside the thumb. */
const RAIL_PAGE_SHARE = 0.9;
/** Shortest thumb, px, used until the stylesheet's own minimum has been read. */
const FALLBACK_SHORTEST_THUMB = 24;

/** One axis, described once so both axes share every piece of code below. */
interface AxisWiring {
  /** Whether this axis has a thumb at all. */
  managed: boolean;
  rail: HTMLElement | null;
  grip: HTMLElement | null;
  /** Layer class while this axis overflows. */
  scrollsClass: string;
  /** CSS property holding the grip's minimum length. */
  minimumProperty: "min-height" | "min-width";
  /** Shortest thumb, px, read from the stylesheet. */
  shortestThumb: number;
  /** The latest measured placement; drags read it. */
  placement: ThumbPlacement | null;
  /** Pointer coordinate along this axis. */
  pointerAlong: (event: PointerEvent) => number;
  /** Visible, content and scroll lengths of the box along this axis. */
  readBox: (
    box: HTMLElement,
  ) => [visible: number, content: number, scroll: number];
  /** Rail length along this axis. */
  railLength: (rail: HTMLElement) => number;
  /** Moves the box's scroll position along this axis. */
  scrollTo: (box: HTMLElement, position: number) => void;
  /** Writes the grip's length and offset. */
  drawGrip: (grip: HTMLElement, placement: ThumbPlacement) => void;
}

/** An axis that has its rail and grip and is drawn. */
type DrawnAxis = AxisWiring & { rail: HTMLElement; grip: HTMLElement };

/**
 * Reads a length in px from the computed style, or `fallback` when the value is not a number.
 *
 * @param element - Element to read.
 * @param property - CSS property name.
 * @param fallback - Value used when the property does not resolve to a number.
 * @returns The length in px.
 */
const readPixels = (element: Element, property: string, fallback: number) => {
  const value = parseFloat(
    getComputedStyle(element).getPropertyValue(property),
  );
  return Number.isFinite(value) ? value : fallback;
};

/**
 * Whether an overflow value lets the box scroll. With `hidden`, `clip` or `visible` content may be
 * larger than the box yet cannot be scrolled, and a thumb there would move nothing.
 *
 * @param overflow - Computed `overflow-x` or `overflow-y`.
 * @returns `true` for `auto` and `scroll`.
 */
const scrollsOn = (overflow: string) =>
  overflow === "auto" || overflow === "scroll";

/**
 * Draws floating thumbs over an existing scroll box.
 *
 * @param elements - See {@link FloatingScrollbarElements}.
 * @returns Nothing; it writes into the given elements.
 * @throws When the scroll box, layer or stage ref is not attached as the effect runs: the
 *   component was mounted without its box, and a silent no-op would look like a box with nothing
 *   to scroll.
 */
export const useFloatingScrollbar = ({
  scrollBoxRef,
  layerRef,
  stageRef,
  verticalRailRef,
  verticalGripRef,
  horizontalRailRef,
  horizontalGripRef,
  axes,
  fadeDelay,
}: FloatingScrollbarElements): void =>
  useEffect(() => {
    const box = scrollBoxRef.current;
    const layer = layerRef.current;
    const stage = stageRef.current;
    if (!box || !layer || !stage)
      throw new Error(
        "useFloatingScrollbar: the scroll box, layer and stage refs must be attached before the effect runs.",
      );
    const boxStyle = getComputedStyle(box);
    const vertical: AxisWiring = {
      managed: axes !== "horizontal" && scrollsOn(boxStyle.overflowY),
      rail: verticalRailRef.current,
      grip: verticalGripRef.current,
      scrollsClass: "_scrollsY",
      minimumProperty: "min-height",
      shortestThumb: FALLBACK_SHORTEST_THUMB,
      placement: null,
      pointerAlong: ({ clientY }) => clientY,
      readBox: ({ clientHeight, scrollHeight, scrollTop }) => [
        clientHeight,
        scrollHeight,
        scrollTop,
      ],
      railLength: ({ clientHeight }) => clientHeight,
      scrollTo: (target, position) => void (target.scrollTop = position),
      drawGrip: ({ style }, { thumbLength, thumbStart }) => {
        style.height = `${thumbLength}px`;
        style.transform = `translateY(${thumbStart}px)`;
      },
    };
    const horizontal: AxisWiring = {
      managed: axes !== "vertical" && scrollsOn(boxStyle.overflowX),
      rail: horizontalRailRef.current,
      grip: horizontalGripRef.current,
      scrollsClass: "_scrollsX",
      minimumProperty: "min-width",
      shortestThumb: FALLBACK_SHORTEST_THUMB,
      placement: null,
      pointerAlong: ({ clientX }) => clientX,
      // A right-to-left box reports a negative `scrollLeft`; the distance from the start is its size.
      readBox: ({ clientWidth, scrollWidth, scrollLeft }) => [
        clientWidth,
        scrollWidth,
        Math.abs(scrollLeft),
      ],
      railLength: ({ clientWidth }) => clientWidth,
      scrollTo: (target, position) => void (target.scrollLeft = position),
      drawGrip: ({ style }, { thumbLength, thumbStart }) => {
        style.width = `${thumbLength}px`;
        style.transform = `translateX(${thumbStart}px)`;
      },
    };
    const wiredAxes = [vertical, horizontal].filter(
      (axis): axis is DrawnAxis => axis.managed && !!axis.rail && !!axis.grip,
    );
    box.setAttribute(FLOATING_SCROLLBAR_ATTRIBUTE, "");
    const presence = createThumbPresence({
      fadeDelay,
      onPresenceChange: (shown) => layer.classList.toggle(SHOWN_CLASS, shown),
    });
    // The minimum thumb lengths are stylesheet constants, read once and again only on a resize
    // (the one moment a theme or font change can move them): `getComputedStyle` on every scroll
    // tick and keystroke would force a style pass each time.
    const readShortestThumbs = () =>
      wiredAxes.forEach((axis) => {
        axis.shortestThumb = readPixels(
          axis.grip,
          axis.minimumProperty,
          FALLBACK_SHORTEST_THUMB,
        );
      });
    readShortestThumbs();
    /** What the last read measured, for the write half; `null` before the first read. */
    let measured: {
      stageLeft: number;
      stageTop: number;
      stageWidth: number;
      stageHeight: number;
    } | null = null;
    // READ AND WRITE ARE SEPARATE HALVES, booked into the frame every scrollbar shares, so all
    // reads of a frame run before any write and the page is laid out once per frame.
    const read = () => {
      const layerBox = layer.getBoundingClientRect();
      const scrollBox = box.getBoundingClientRect();
      // The stage lands on the box's client area, measured from wherever the zero-size layer is
      // drawn now. No scroll offset enters it, so the stage never reaches past the content and
      // never holds the scroll area open.
      measured = {
        stageLeft: scrollBox.left + box.clientLeft - layerBox.left,
        stageTop: scrollBox.top + box.clientTop - layerBox.top,
        stageWidth: box.clientWidth,
        stageHeight: box.clientHeight,
      };
      // Drags read the placement, so it is refreshed here: a drag starting between a read and a
      // write acts on what was just measured.
      wiredAxes.forEach((axis) => {
        const [visible, content, scroll] = axis.readBox(box);
        axis.placement = placeThumb(
          visible,
          content,
          scroll,
          axis.railLength(axis.rail),
          axis.shortestThumb,
        );
      });
    };
    const write = () => {
      if (!measured) return;
      const { stageLeft, stageTop, stageWidth, stageHeight } = measured;
      stage.style.transform = `translate(${stageLeft}px, ${stageTop}px)`;
      stage.style.width = `${stageWidth}px`;
      stage.style.height = `${stageHeight}px`;
      wiredAxes.forEach(({ placement, grip, scrollsClass, drawGrip }) => {
        if (!placement) return;
        layer.classList.toggle(scrollsClass, placement.scrollable);
        if (placement.scrollable) drawGrip(grip, placement);
      });
    };
    const pass: FramePass = { read, write };
    const book = () => bookFramePass(pass);
    const onScroll = () => {
      presence.noteScroll();
      book();
    };
    box.addEventListener("scroll", onScroll, { passive: true });
    box.addEventListener("input", book);
    const sizeWatcher = new ResizeObserver(() => {
      readShortestThumbs();
      book();
    });
    sizeWatcher.observe(box);
    // Children only: character data fires once per typed character in the largest subtrees (the
    // report editor); text edits already arrive as `input` and size changes through the watcher.
    const childWatcher = new MutationObserver(book);
    childWatcher.observe(box, { childList: true, subtree: true });
    /**
     * Wires one axis: dragging its grip, paging by a press on its rail, the pointer hold.
     *
     * @param axis - The axis to wire.
     * @returns A function that removes every listener it added.
     */
    const wirePointer = (axis: DrawnAxis) => {
      const { rail, grip } = axis;
      const onGripDown = (down: PointerEvent) => {
        down.preventDefault();
        down.stopPropagation();
        const start = axis.placement;
        if (!start?.scrollable) return;
        grip.setPointerCapture(down.pointerId);
        presence.holdByDrag(true);
        layer.classList.add(GRABBED_CLASS);
        const pointerOrigin = axis.pointerAlong(down);
        const railLength = axis.railLength(rail);
        const onGripMove = (move: PointerEvent) =>
          axis.scrollTo(
            box,
            scrollPositionForThumb(
              start.thumbStart + axis.pointerAlong(move) - pointerOrigin,
              railLength,
              start.thumbLength,
              start.scrollRange,
            ),
          );
        const onGripUp = ({ pointerId }: PointerEvent) => {
          if (grip.hasPointerCapture(pointerId))
            grip.releasePointerCapture(pointerId);
          presence.holdByDrag(false);
          layer.classList.remove(GRABBED_CLASS);
          grip.removeEventListener("pointermove", onGripMove);
          grip.removeEventListener("pointerup", onGripUp);
          grip.removeEventListener("pointercancel", onGripUp);
        };
        grip.addEventListener("pointermove", onGripMove);
        grip.addEventListener("pointerup", onGripUp);
        grip.addEventListener("pointercancel", onGripUp);
      };
      const onRailDown = (down: PointerEvent) => {
        const { placement } = axis;
        if (down.target === grip || !placement?.scrollable) return;
        const railBox = rail.getBoundingClientRect();
        const pressedAt =
          axis.pointerAlong(down) -
          (axis === vertical ? railBox.top : railBox.left);
        const [visible] = axis.readBox(box);
        const page =
          (pressedAt < placement.thumbStart ? -visible : visible) *
          RAIL_PAGE_SHARE;
        if (axis === vertical) box.scrollTop += page;
        else box.scrollLeft += page;
      };
      const onRailEnter = () => presence.holdByPointer(true);
      const onRailLeave = () => presence.holdByPointer(false);
      grip.addEventListener("pointerdown", onGripDown);
      rail.addEventListener("pointerdown", onRailDown);
      rail.addEventListener("pointerenter", onRailEnter);
      rail.addEventListener("pointerleave", onRailLeave);
      return () => {
        grip.removeEventListener("pointerdown", onGripDown);
        rail.removeEventListener("pointerdown", onRailDown);
        rail.removeEventListener("pointerenter", onRailEnter);
        rail.removeEventListener("pointerleave", onRailLeave);
      };
    };
    const unwirePointers = wiredAxes.map(wirePointer);
    // The first pass runs at once: a scrollbar mounting alone has nothing to batch with, and a
    // frame of waiting would show the thumb out of place.
    read();
    write();
    return () => {
      box.removeEventListener("scroll", onScroll);
      box.removeEventListener("input", book);
      sizeWatcher.disconnect();
      childWatcher.disconnect();
      unwirePointers.forEach((unwire) => unwire());
      presence.release();
      withdrawFramePass(pass);
      box.removeAttribute(FLOATING_SCROLLBAR_ATTRIBUTE);
    };
  }, [
    scrollBoxRef,
    layerRef,
    stageRef,
    verticalRailRef,
    verticalGripRef,
    horizontalRailRef,
    horizontalGripRef,
    axes,
    fadeDelay,
  ]);
