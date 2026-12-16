/**
 * The drag threshold — the rule separating a click from a drag on every
 * grabbable surface of the dock: pane headers, rails and resize seams.
 *
 * Below the threshold NOTHING happens: no gesture starts, no pane is carried, no
 * layout hops. That is what stops an ordinary click on a pane header from nudging
 * a radiologist's arrangement, and it is why the dock animates only on an
 * intentional move rather than twitching under every press. Past the threshold
 * the gesture starts exactly once and then streams every move.
 *
 * The rest of the file is about ending cleanly, and it is the half that hurts.
 * A gesture surviving its own release — or an Escape, an alt-tab, a lost pointer
 * capture, or an abort raised from inside the move handler — leaves global
 * listeners armed on the window and the document, so panes go on following a
 * pointer that is no longer pressed and the reader's layout rearranges itself
 * under their hand. Each case therefore checks both halves: that the end fired,
 * and that a later move is ignored.
 *
 * Harness: `armThresholdDrag` receives a React pointer event and attaches NATIVE
 * listeners to its `currentTarget`, so the helpers fabricate the former and
 * dispatch the latter onto a real element. The `blur` in `afterEach` disarms
 * whatever a case left running — the under-threshold gesture never ends on its
 * own — so its window and document listeners cannot leak into the next test.
 */

import type { PointerEvent as ReactPointerEvent } from "react";
import {
  armThresholdDrag,
  DRAG_THRESHOLD_PX,
} from "@/modules/dock/thresholdGesture";

const pointerDownOn = (element: HTMLElement): ReactPointerEvent<HTMLElement> =>
  ({
    currentTarget: element,
    pointerId: 1,
    clientX: 0,
    clientY: 0,
  }) as unknown as ReactPointerEvent<HTMLElement>;

const dispatch = (element: HTMLElement, type: string, x: number, y: number) =>
  element.dispatchEvent(
    Object.assign(new Event(type), { clientX: x, clientY: y, pointerId: 1 }),
  );

/** The threshold drag gesture. */
describe("armThresholdDrag", () => {
  afterEach(() => window.dispatchEvent(new Event("blur")));

  /** Pins nothing before the threshold; fails when a hover starts a drag. */
  it("does nothing while movement stays under the threshold (no hover-start)", () => {
    const el = document.createElement("div");
    const onStart = jest.fn();
    const onMove = jest.fn();
    armThresholdDrag(pointerDownOn(el), { onStart, onMove });
    dispatch(el, "pointermove", DRAG_THRESHOLD_PX - 1, 0);
    dispatch(el, "pointermove", 0, DRAG_THRESHOLD_PX - 1);
    expect(onStart).not.toHaveBeenCalled();
    expect(onMove).not.toHaveBeenCalled();
  });

  /** Pins a start past the threshold and then moves; fails when either is missing. */
  it("starts once past the threshold and then streams moves", () => {
    const el = document.createElement("div");
    const onStart = jest.fn();
    const onMove = jest.fn();
    armThresholdDrag(pointerDownOn(el), { onStart, onMove });
    dispatch(el, "pointermove", 10, 0);
    dispatch(el, "pointermove", 20, 0);
    expect(onStart).toHaveBeenCalledTimes(1);
    expect(onMove).toHaveBeenCalledTimes(2);
  });

  /** Pins teardown on pointer-up; fails when moves follow the release. */
  it("tears down on pointer-up so later moves do nothing (no follow-after-release)", () => {
    const el = document.createElement("div");
    const onMove = jest.fn();
    const onEnd = jest.fn();
    armThresholdDrag(pointerDownOn(el), { onStart: jest.fn(), onMove, onEnd });
    dispatch(el, "pointermove", 10, 0);
    dispatch(el, "pointerup", 10, 0);
    expect(onEnd).toHaveBeenCalledTimes(1);
    dispatch(el, "pointermove", 40, 0);
    expect(onMove).toHaveBeenCalledTimes(1);
  });

  /** Pins an abort from inside `onMove`; fails when moves continue. */
  it("aborts cleanly from within onMove and stops streaming", () => {
    const el = document.createElement("div");
    const onEnd = jest.fn();
    const onMove = jest.fn((_x: number, _y: number, abort: () => void) =>
      abort(),
    );
    armThresholdDrag(pointerDownOn(el), { onStart: jest.fn(), onMove, onEnd });
    dispatch(el, "pointermove", 10, 0);
    expect(onEnd).toHaveBeenCalledTimes(1);
    dispatch(el, "pointermove", 40, 0);
    expect(onMove).toHaveBeenCalledTimes(1);
  });

  /** Pins one shot without `onMove`; fails when it streams. */
  it("is one-shot when no onMove is supplied (header hand-off)", () => {
    const el = document.createElement("div");
    const onStart = jest.fn();
    armThresholdDrag(pointerDownOn(el), { onStart });
    dispatch(el, "pointermove", 10, 0);
    dispatch(el, "pointermove", 20, 0);
    expect(onStart).toHaveBeenCalledTimes(1);
  });

  /** Pins an abort on Escape; fails when the resize continues. */
  it("aborts a streaming gesture on Escape (interrupted resize)", () => {
    const el = document.createElement("div");
    const onEnd = jest.fn();
    const onMove = jest.fn();
    armThresholdDrag(pointerDownOn(el), { onStart: jest.fn(), onMove, onEnd });
    dispatch(el, "pointermove", 10, 0);
    document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }));
    expect(onEnd).toHaveBeenCalledTimes(1);
    dispatch(el, "pointermove", 40, 0);
    expect(onMove).toHaveBeenCalledTimes(1);
  });

  /** Pins an abort on window blur; fails when it continues. */
  it("aborts on a window blur (alt-tab / focus loss)", () => {
    const el = document.createElement("div");
    const onEnd = jest.fn();
    const onMove = jest.fn();
    armThresholdDrag(pointerDownOn(el), { onStart: jest.fn(), onMove, onEnd });
    dispatch(el, "pointermove", 10, 0);
    window.dispatchEvent(new Event("blur"));
    expect(onEnd).toHaveBeenCalledTimes(1);
    dispatch(el, "pointermove", 40, 0);
    expect(onMove).toHaveBeenCalledTimes(1);
  });

  /** Pins an abort on a lost pointer capture; fails when it continues. */
  it("aborts on a lost pointer capture", () => {
    const el = document.createElement("div");
    const onEnd = jest.fn();
    const onMove = jest.fn();
    armThresholdDrag(pointerDownOn(el), { onStart: jest.fn(), onMove, onEnd });
    dispatch(el, "pointermove", 10, 0);
    el.dispatchEvent(new Event("lostpointercapture"));
    expect(onEnd).toHaveBeenCalledTimes(1);
    dispatch(el, "pointermove", 40, 0);
    expect(onMove).toHaveBeenCalledTimes(1);
  });
  /**
   * The browser may already have let the pointer go (a synthetic event, a vanished device). Releasing
   * it then throws; a throw escaping before the listeners come off leaves the seam following a
   * pointer nobody holds and the panes frozen where the last move left them.
   */
  it("ends cleanly when the browser has already released the pointer", () => {
    const el = document.createElement("div");
    Object.assign(el, {
      hasPointerCapture: () => false,
      releasePointerCapture: () => {
        throw new Error("NotFoundError: no active pointer");
      },
    });
    const onEnd = jest.fn();
    const onMove = jest.fn();
    armThresholdDrag(pointerDownOn(el), { onStart: jest.fn(), onMove, onEnd });
    dispatch(el, "pointermove", 10, 0);
    expect(() => dispatch(el, "pointerup", 10, 0)).not.toThrow();
    expect(onEnd).toHaveBeenCalledTimes(1);
    dispatch(el, "pointermove", 40, 0);
    expect(onMove).toHaveBeenCalledTimes(1);
  });
});
