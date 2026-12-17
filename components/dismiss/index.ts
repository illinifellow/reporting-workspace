/**
 * @file Dismiss on outside: closes a sheet, popover or panel when a press lands outside it.
 *
 * The caller names its surfaces (the boxes the reader works in) and what closing means. A
 * pointer-down anywhere else closes; one inside a surface does not, so a text selection dragged
 * from inside outwards keeps it open. Two options narrow what counts as outside: `within` limits
 * presses to one region (a press beyond it, e.g. in a floater portalled to the body, is never
 * outside), and `ignore` names elements whose presses run their own action instead (a toggle
 * that would otherwise close and reopen the surface in one click). The listener runs in the
 * capture phase, so a control that stops the press from bubbling still closes the surface.
 */
import { useEffect, useRef } from "react";

/** Spread on a surface element so a container can find its surfaces with {@link SURFACE_SELECTOR}. */
export const SURFACE_MARK = { "data-dismiss-surface": true } as const;

/** Finds the elements carrying {@link SURFACE_MARK}. */
export const SURFACE_SELECTOR = "[data-dismiss-surface]";

/** Options of {@link useDismissOnOutside}. */
export interface DismissOnOutsideOptions {
  /** Whether the surface is open and listening; `true` by default. */
  enabled?: boolean;
  /** The region a press must land in to count; absent or `null`: the whole document. */
  within?: () => Element | null;
  /** A selector; a press inside a matching element is not outside. Absent: none. */
  ignore?: string;
}

/**
 * Calls `onDismiss` on a pointer-down outside every surface.
 *
 * @param surfaces - Returns the surface elements at the moment of the press; `null` entries and
 *   an empty list are allowed (then every counted press is outside).
 * @param onDismiss - Closes the surface; read at the press, so a new function each render is fine.
 * @param options - See {@link DismissOnOutsideOptions}.
 */
export const useDismissOnOutside = (
  surfaces: () => Iterable<Element | null>,
  onDismiss: () => void,
  { enabled = true, within, ignore }: DismissOnOutsideOptions = {},
) => {
  const latest = useRef({ surfaces, onDismiss, within, ignore });
  latest.current = { surfaces, onDismiss, within, ignore };
  useEffect(() => {
    if (!enabled) return;
    const onPointerDown = (event: PointerEvent) => {
      const target = event.target;
      if (!(target instanceof Element)) return;
      const current = latest.current;
      const region = current.within?.();
      if (region && !region.contains(target)) return;
      if (current.ignore && target.closest(current.ignore)) return;
      for (const surface of current.surfaces())
        if (surface?.contains(target)) return;
      current.onDismiss();
    };
    document.addEventListener("pointerdown", onPointerDown, true);
    return () =>
      document.removeEventListener("pointerdown", onPointerDown, true);
  }, [enabled]);
};
