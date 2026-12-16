/**
 * EMBEDDING: the element OHIF's popovers (tooltips, menus, dialogs, selects) portal into.
 *
 * Standalone OHIF portals into `<body>`, which it owns. Embedded, the host gives one body-level box
 * carrying the viewer's scope class, so the host's viewer styles reach portalled content and none of
 * the host's own page. Unset (no host), Radix and `createPortal` fall back to `<body>`.
 */
let portalContainer: HTMLElement | undefined;

/**
 * Sets the element popovers portal into.
 *
 * @param container - The host's portal box; `undefined` returns to `<body>`.
 */
export const setPortalContainer = (container?: HTMLElement) => {
  portalContainer = container;
};

/**
 * Reads the element popovers portal into.
 *
 * @returns The host's portal box, or `undefined` when the host set none (Radix then uses `<body>`).
 */
export const getPortalContainer = () => portalContainer;
