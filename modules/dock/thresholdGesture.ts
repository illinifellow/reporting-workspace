"use client";
/**
 * @file workstation/dock/thresholdGesture — a small, framework-agnostic pointer
 * gesture primitive shared by the dock's two draggable affordances (the pane
 * header drag and the resize divider).
 *
 * A gesture is ARMED on a pointer-down but does nothing until the pointer travels
 * past a small threshold, so a plain click/press never begins a drag or a resize.
 * Once armed it runs entirely off NATIVE pointer listeners bound to the pressed
 * element with pointer capture — never off React props — so the gesture cannot be
 * orphaned by a re-render that swaps the element's handlers, and teardown (release
 * capture + detach listeners) is GUARANTEED on pointer-up, pointer-cancel, a lost
 * pointer capture, a window blur (alt-tab), an Escape keypress, or a caller abort.
 * That guarantee is what makes both the header drag and the divider resize immune to
 * the "keeps following the cursor after release / on hover / after alt-tab" class of
 * leaks: nothing moves unless a started gesture's own live listeners are driving it,
 * and those are always torn down — even when the interaction is interrupted abnormally.
 *
 * Key dependencies: React's pointer-event typing only (no React state, no DOM
 * framework).
 */
import type { PointerEvent as ReactPointerEvent } from "react";
import { DOCK_TUNING } from "@/modules/dock/types";

/** Pointer travel (px) before a press turns from a click into a drag/resize, when unset. */
export const DRAG_THRESHOLD_PX = DOCK_TUNING.dragThreshold;

/**
 * Handlers driving an armed threshold gesture.
 */
export interface ThresholdGestureHandlers {
  /**
   * Called ONCE, with the pointer's current client coords, the first time travel
   * exceeds the threshold — i.e. when the gesture actually begins. A press released
   * before the threshold never calls this (it was a plain click).
   */
  onStart: (clientX: number, clientY: number) => void;
  /**
   * Called for every pointer move AFTER {@link ThresholdGestureHandlers.onStart},
   * so the caller can track a live drag. Its `abort` argument ends the gesture
   * immediately (running {@link ThresholdGestureHandlers.onEnd} once and tearing
   * down), letting the caller bail when its target becomes invalid mid-gesture.
   * Omit for a ONE-SHOT gesture that hands off after start (e.g. a pane-header drag
   * that then continues on a separate shield overlay): with no `onMove` the gesture
   * tears itself down immediately after `onStart`.
   */
  onMove?: (clientX: number, clientY: number, abort: () => void) => void;
  /**
   * Called exactly once when a STARTED gesture ends — on pointer-up/cancel or a
   * caller abort — to tear down the caller's own transient state. Never called when
   * the press did not cross the threshold (the gesture never started).
   */
  onEnd?: () => void;
  /**
   * Travel (px) before the gesture starts; defaults to {@link DRAG_THRESHOLD_PX}.
   */
  threshold?: number;
}

/**
 * Arms a threshold gesture on the element that received `event`.
 *
 * Captures the pointer on `event.currentTarget` and binds native pointer listeners
 * to it. Movement under the threshold does nothing; once the threshold is crossed
 * the gesture starts ({@link ThresholdGestureHandlers.onStart}) and — when an
 * `onMove` is supplied — streams moves until pointer-up/cancel or a caller abort,
 * always running teardown exactly once. With no `onMove` it starts and tears down
 * in one step, leaving the caller to continue the drag elsewhere.
 *
 * @param event - The originating pointer-down (its `currentTarget` is captured).
 * @param handlers - {@link ThresholdGestureHandlers}.
 */
export const armThresholdDrag = (
  event: ReactPointerEvent<HTMLElement>,
  handlers: ThresholdGestureHandlers,
): void => {
  const handle = event.currentTarget;
  const pointerId = event.pointerId;
  const startX = event.clientX;
  const startY = event.clientY;
  const threshold = handlers.threshold ?? DRAG_THRESHOLD_PX;
  let started = false;
  let finished = false;
  // Abort on an Escape keypress — the conventional "cancel this drag/resize" gesture.
  const onKeyDown = (keyEvent: KeyboardEvent) => {
    if (keyEvent.key === "Escape") stop();
  };
  const stop = () => {
    if (finished) return;
    finished = true;
    // Released only while held: releasing a pointer the browser has already let go throws, and a
    // throw here would leave every listener below attached — a gesture that never ends.
    if (handle.hasPointerCapture?.(pointerId))
      handle.releasePointerCapture(pointerId);
    handle.removeEventListener("pointermove", move);
    handle.removeEventListener("pointerup", stop);
    handle.removeEventListener("pointercancel", stop);
    // Abnormal-interruption teardown: a lost pointer capture (the element left the
    // DOM, or another element captured), a window blur (alt-tab / focus loss), and the
    // Escape key all end the gesture cleanly so nothing is left following the cursor.
    handle.removeEventListener("lostpointercapture", stop);
    if (typeof window !== "undefined") window.removeEventListener("blur", stop);
    if (typeof document !== "undefined")
      document.removeEventListener("keydown", onKeyDown);
    if (started) handlers.onEnd?.();
  };
  const move = (moveEvent: PointerEvent) => {
    if (!started) {
      if (
        Math.hypot(moveEvent.clientX - startX, moveEvent.clientY - startY) <
        threshold
      )
        return;
      started = true;
      handlers.onStart(moveEvent.clientX, moveEvent.clientY);
      if (!handlers.onMove) {
        stop();
        return;
      }
    }
    handlers.onMove?.(moveEvent.clientX, moveEvent.clientY, stop);
  };
  // CAPTURE IF THE BROWSER WILL GIVE IT, AND CARRY ON IF IT WILL NOT. `setPointerCapture`
  // throws `NotFoundError` when the pointer it names is no longer active — a pointer the
  // browser has already released, a synthetic event, a device that vanished mid-gesture.
  // The capture is an OPTIMISATION here (it keeps the move events coming when the pointer
  // leaves the handle); the drag shield already guarantees delivery, so losing it costs
  // nothing, while letting the throw escape took down the whole page for a gesture that
  // would otherwise have worked.
  try {
    handle.setPointerCapture?.(pointerId);
  } catch {
    // No active pointer to capture: the listeners below still drive the gesture.
  }
  handle.addEventListener("pointermove", move);
  handle.addEventListener("pointerup", stop);
  handle.addEventListener("pointercancel", stop);
  handle.addEventListener("lostpointercapture", stop);
  if (typeof window !== "undefined") window.addEventListener("blur", stop);
  if (typeof document !== "undefined")
    document.addEventListener("keydown", onKeyDown);
};
