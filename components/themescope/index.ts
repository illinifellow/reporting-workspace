/**
 * The theme scope of an element: the theme of the nearest ancestor that shows its subtree in a
 * theme of its own (`data-theme` below <html>). A floating surface portalled out of such a subtree
 * (a menu, a select's sheet) wears it, so it opens in the theme of the place it was opened from.
 */

/**
 * @param element - The element a floating surface is anchored to, or `null` before it mounts.
 * @returns The `data-theme` of its nearest scoped ancestor, or `undefined` when it follows the
 * page (no such ancestor, or no element).
 */
export const themeScopeOf = (
  element: Element | null | undefined,
): string | undefined => {
  const scope = element?.closest<HTMLElement>("[data-theme]");
  return scope && scope !== document.documentElement
    ? scope.dataset.theme
    : undefined;
};
