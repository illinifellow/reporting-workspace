/**
 * @file workstation/dock/rectGeometry — the convergence gate for the dock's
 * measure→setRects loop.
 *
 * The dock measures each leaf slot's rectangle (via `getBoundingClientRect`) after
 * every layout change and on any ResizeObserver / window-resize / divider-drag tick,
 * then commits the result to React state. That state write is guarded by an equality
 * check so a re-measure that yields the SAME geometry returns the previous reference
 * and does NOT re-render — otherwise measure→setState→re-render→measure spins forever
 * and React aborts with "Maximum update depth exceeded".
 *
 * The equality check MUST be epsilon-tolerant, not exact. `getBoundingClientRect`
 * returns sub-pixel floats that differ in their last bits between calls even for a
 * physically static layout, and — critically — a flex seam can land on a boundary
 * near `N.5`, so ROUNDING to integers makes it flip between `N` and `N+1` as the
 * floating-point noise changes sign, which an exact comparison sees as a change on
 * every pass → the loop never converges. Comparing the raw floats within a
 * sub-half-pixel epsilon fixes this at the root: once the layout has physically
 * settled, every subsequent measurement is within epsilon of the committed one, so
 * the map compares EQUAL and the loop halts. It cannot drift, because the committed
 * value is only replaced when a rect differs by MORE than epsilon (a real move); a
 * static layout's jitter (≪ epsilon) never replaces it, so nothing accumulates.
 *
 * Convergence guarantee: for any transition (drag/drop/collapse/reorder/resize/window
 * resize), the skeleton reflows to a fixed geometry in a single pass (the skeleton
 * carries no CSS transitions), so after that pass every measurement equals it within
 * epsilon and {@link areRectMapsEqual} returns `true` → `setRects` returns the prior
 * reference → no further render → the loop terminates in finite time.
 *
 * Key dependencies: the {@link Rect} type. No React, no DOM.
 */
import type { Rect } from "@/modules/dock/types";

/**
 * Half-pixel tolerance for treating two measured rectangles as equal. Below one
 * pixel, so any real geometry change (≥ 1px) is still detected, while sub-pixel
 * float jitter and `N.5`-boundary flips are absorbed — which is what guarantees the
 * measurement loop converges.
 */
export const RECT_EPSILON_PX = 0.5;

/**
 * Reports whether two rectangles are equal within {@link RECT_EPSILON_PX} on every
 * field. `NaN` on any field (a detached/again-unmeasured element) compares as
 * NOT-equal, so a transient bad measurement is replaced once real values arrive
 * rather than being latched.
 *
 * @param a - First rectangle.
 * @param b - Second rectangle.
 * @returns `true` when all four fields differ by less than the epsilon.
 */
export const rectsAlmostEqual = (a: Rect, b: Rect): boolean =>
  Math.abs(a.top - b.top) < RECT_EPSILON_PX &&
  Math.abs(a.left - b.left) < RECT_EPSILON_PX &&
  Math.abs(a.width - b.width) < RECT_EPSILON_PX &&
  Math.abs(a.height - b.height) < RECT_EPSILON_PX;

/**
 * Structural, epsilon-tolerant equality for two leaf-rectangle maps, so a
 * re-measurement only triggers a re-render when geometry ACTUALLY changed by at
 * least ~half a pixel — the gate that halts the measure→setRects loop.
 *
 * Two maps are equal iff they hold the same keys (an added/removed leaf is a change)
 * and every rectangle matches its counterpart within {@link RECT_EPSILON_PX}. The
 * size check plus verifying every key of `a` exists in `b` proves the key sets are
 * identical (equal cardinality + one-way inclusion ⇒ set equality).
 *
 * @param a - Previous rectangle map.
 * @param b - Newly measured rectangle map.
 * @returns `true` when both maps hold the same leaves with almost-equal rectangles.
 */
export const areRectMapsEqual = (
  a: Map<string, Rect>,
  b: Map<string, Rect>,
): boolean => {
  if (a.size !== b.size) return false;
  for (const [leafId, rectA] of Array.from(a.entries())) {
    const rectB = b.get(leafId);
    if (!rectB || !rectsAlmostEqual(rectA, rectB)) return false;
  }
  return true;
};
