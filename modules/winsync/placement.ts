/**
 * @file Where a pane's own window opens: the bounds it had last time, kept per pane, checked
 * against the screens of this computer.
 *
 * Pure: the browser reads (window bounds, the Window Management API) live in `screens.ts`, the
 * memory in the `winsync` slice and IndexedDB.
 */
import type { PaneId } from "@/modules/workstation/panes";

/** A window's outer box in screen pixels, across every screen of the computer. */
export interface WindowBounds {
  left: number;
  top: number;
  width: number;
  height: number;
}

/** The usable area of one screen (without the dock and menu bar), in the same pixels. */
export interface ScreenArea {
  availLeft: number;
  availTop: number;
  availWidth: number;
  availHeight: number;
}

/** The remembered bounds of each pane's window. */
export type PanePlacements = Partial<Record<PaneId, WindowBounds>>;

/** IndexedDB key of the remembered bounds: this computer's screens, so never sent to the server. */
export const PLACEMENTS_SETTING_KEY = "winsync.placements";

/**
 * Tells whether a value is a usable box (whole positive size, finite position).
 *
 * @param value - Anything read back from storage.
 * @returns `true` for a {@link WindowBounds}.
 */
export const isWindowBounds = (value: unknown): value is WindowBounds => {
  const box = value as Partial<WindowBounds> | null;
  return (
    !!box &&
    [box.left, box.top, box.width, box.height].every(Number.isFinite) &&
    (box.width ?? 0) > 0 &&
    (box.height ?? 0) > 0
  );
};

/**
 * Tells whether enough of a window's top strip lies on one of the screens for the reader to grab
 * and move it: a screen unplugged since, or a resolution change, puts it out of reach.
 *
 * @param bounds - The window's box.
 * @param screens - The screens, or `null` when the browser does not say (then any box is kept).
 * @param grip - How much of the strip must be on a screen, px each way.
 * @returns `true` when the box may be used as it is.
 */
export const isReachable = (
  bounds: WindowBounds,
  screens: readonly ScreenArea[] | null,
  grip: number,
): boolean =>
  !screens ||
  screens.some(
    (screen) =>
      Math.min(
        bounds.left + bounds.width,
        screen.availLeft + screen.availWidth,
      ) -
        Math.max(bounds.left, screen.availLeft) >=
        grip &&
      Math.min(bounds.top + grip, screen.availTop + screen.availHeight) -
        Math.max(bounds.top, screen.availTop) >=
        grip,
  );

/**
 * The `window.open` features of a pane window.
 *
 * @param bounds - The remembered box, or `null` for the default size where the browser puts it.
 * @param fallback - The default size.
 * @returns E.g. `popup,left=1920,top=40,width=960,height=760`.
 */
export const windowFeatures = (
  bounds: WindowBounds | null,
  fallback: { width: number; height: number },
): string =>
  bounds
    ? `popup,left=${Math.round(bounds.left)},top=${Math.round(bounds.top)},width=${Math.round(bounds.width)},height=${Math.round(bounds.height)}`
    : `popup,width=${fallback.width},height=${fallback.height}`;

/**
 * Tells whether two boxes are the same to the pixel.
 *
 * @param first - A box, or `undefined`.
 * @param second - A box, or `undefined`.
 * @returns `true` when both exist and match.
 */
export const sameBounds = (
  first: WindowBounds | undefined,
  second: WindowBounds | undefined,
): boolean =>
  !!first &&
  !!second &&
  first.left === second.left &&
  first.top === second.top &&
  first.width === second.width &&
  first.height === second.height;
