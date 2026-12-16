/**
 * Overflow measurement for the hint lane — by how much the hint text exceeds the
 * lane holding it.
 *
 * This number is the sole input that decides whether a hint scrolls, so it has
 * to go positive the moment the lane is too narrow, return to zero when it is
 * not, and above all re-measure LIVE. The regression it guards is a hint
 * measured once on a comfortable status bar and never again: squeeze the
 * workstation, and the hint keeps its old verdict of "fits", never scrolls, and
 * its tail is permanently unreadable at exactly the width where reading it
 * matters most.
 *
 * The last case joins the two halves that ship together: the measured overflow
 * is fed to the real plan builder, so narrowing a lane that fit must flip the
 * plan from static to a running marquee. Either piece can be correct alone while
 * the pair does nothing.
 *
 * Harness: jsdom reports zero for both `clientWidth` and `scrollWidth` and ships
 * no `ResizeObserver`, so both are supplied here. The stub observer keeps its
 * callback so a test can fire a resize on demand after redefining the widths.
 */

import { render, screen, act } from "@testing-library/react";
import { useRef } from "react";
import { useOverflowMeasure } from "@/components/hoverHint/useOverflowMeasure";
import { buildMarqueePlan } from "@/components/hoverHint/marqueePlan";

const observerCallbacks: Array<() => void> = [];
/** A ResizeObserver double whose callback the test fires by hand. */
class ControllableResizeObserver {
  constructor(callback: () => void) {
    observerCallbacks.push(callback);
  }
  observe() {}
  unobserve() {}
  disconnect() {}
}

/**
 * Fires every live observer callback, as a real resize of the pane would.
 *
 * @returns Nothing; every recorded observer callback runs inside `act`.
 */
const fireResize = () => act(() => observerCallbacks.forEach((cb) => cb()));

/**
 * Overrides the layout widths the hook reads; jsdom reports 0 for both.
 *
 * @param el - The element to override.
 * @param widths - `clientWidth` and `scrollWidth` to report; an absent one is left alone.
 */
const setWidths = (
  el: HTMLElement,
  { clientWidth, scrollWidth }: { clientWidth?: number; scrollWidth?: number },
) => {
  if (clientWidth !== undefined)
    Object.defineProperty(el, "clientWidth", {
      configurable: true,
      value: clientWidth,
    });
  if (scrollWidth !== undefined)
    Object.defineProperty(el, "scrollWidth", {
      configurable: true,
      value: scrollWidth,
    });
};

/**
 * Exposes the measured overflow, plus refs onto the lane and the text inside it.
 *
 * @returns The lane and text elements and the measured overflow.
 */
const Probe = () => {
  const laneRef = useRef<HTMLDivElement>(null);
  const textRef = useRef<HTMLSpanElement>(null);
  const overflowPx = useOverflowMeasure(laneRef, textRef, "hint");
  return (
    <div ref={laneRef} data-testid={"lane"}>
      <span ref={textRef} data-testid={"text"}>
        a long hint
      </span>
      <span data-testid={"overflow"}>{overflowPx}</span>
    </div>
  );
};

/** Measuring how far a hint overflows its lane. */
describe("useOverflowMeasure", () => {
  let originalResizeObserver: typeof ResizeObserver;
  beforeEach(() => {
    observerCallbacks.length = 0;
    originalResizeObserver = globalThis.ResizeObserver;
    globalThis.ResizeObserver =
      ControllableResizeObserver as unknown as typeof ResizeObserver;
  });
  afterEach(() => {
    globalThis.ResizeObserver = originalResizeObserver;
  });

  /** Pins a positive overflow in a narrow lane; fails when it reads zero. */
  it("reports a positive overflow when the text is wider than a NARROW lane", () => {
    render(<Probe />);
    setWidths(screen.getByTestId("lane"), { clientWidth: 40 });
    setWidths(screen.getByTestId("text"), { scrollWidth: 300 });
    fireResize();
    expect(screen.getByTestId("overflow")).toHaveTextContent("260");
  });

  /** Pins zero overflow in a wide lane; fails when it reads positive. */
  it("reports zero overflow when the text fits a WIDE lane", () => {
    render(<Probe />);
    setWidths(screen.getByTestId("lane"), { clientWidth: 500 });
    setWidths(screen.getByTestId("text"), { scrollWidth: 300 });
    fireResize();
    expect(screen.getByTestId("overflow")).toHaveTextContent("0");
  });

  /** Pins a fresh measure after the lane shrinks; fails when the old value sticks. */
  it("re-arms live when a wide lane is shrunk to a narrow one", () => {
    render(<Probe />);
    setWidths(screen.getByTestId("lane"), { clientWidth: 500 });
    setWidths(screen.getByTestId("text"), { scrollWidth: 300 });
    fireResize();
    expect(screen.getByTestId("overflow")).toHaveTextContent("0");
    setWidths(screen.getByTestId("lane"), { clientWidth: 120 });
    fireResize();
    expect(screen.getByTestId("overflow")).toHaveTextContent("180");
  });

  /**
   * Pins the marquee turning from static to scrolling as the lane narrows; fails when it stays
   * static.
   */
  it("the marquee plan transitions idle → scrolling as the lane is shrunk narrow", () => {
    render(<Probe />);
    const planFor = (): string => {
      const overflowPx = Number(screen.getByTestId("overflow").textContent);
      return buildMarqueePlan({ overflowPx }).kind;
    };
    setWidths(screen.getByTestId("lane"), { clientWidth: 500 });
    setWidths(screen.getByTestId("text"), { scrollWidth: 300 });
    fireResize();
    expect(planFor()).toBe("static");
    setWidths(screen.getByTestId("lane"), { clientWidth: 120 });
    fireResize();
    expect(planFor()).toBe("marquee");
  });
});
