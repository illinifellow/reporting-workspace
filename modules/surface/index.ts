/**
 * Surfaces: named places of the interface (`data-surface="pane.viewer"`, `rail.settings.open`)
 * and the soft pulse that marks where an action landed.
 *
 * A command names its surface; when it runs from the keyboard, the palette or (later) voice, the
 * surface gets `data-voice-pulse` for one pulse and the global stylesheet draws a fading ring.
 * One mechanism for every module: nothing but the attribute is written, and it is removed when
 * the pulse ends.
 */

/** How long the pulse attribute stays, ms (the ring's animation length in `pages/styles.scss`). */
export const PULSE_MS = 900;

/**
 * Finds a surface in the document.
 *
 * @param id - Surface id.
 * @param root - Where to look (the document by default).
 * @returns The element, or `null`.
 */
export const findSurface = (
  id: string,
  root: ParentNode | null = typeof document === "undefined" ? null : document,
): HTMLElement | null =>
  root?.querySelector<HTMLElement>(`[data-surface="${CSS.escape(id)}"]`) ??
  null;

/**
 * Pulses a surface once.
 *
 * @param id - Surface id.
 * @param root - Where to look (the document by default).
 * @returns Whether the surface was found.
 */
export const pulseSurface = (id: string, root?: ParentNode | null): boolean => {
  const element = findSurface(id, root);
  if (!element) return false;
  element.removeAttribute("data-voice-pulse");
  // Re-adding the attribute in the next frame restarts the animation of a repeated pulse.
  requestAnimationFrame(() => {
    element.setAttribute("data-voice-pulse", "");
    window.setTimeout(
      () => element.removeAttribute("data-voice-pulse"),
      PULSE_MS,
    );
  });
  return true;
};
