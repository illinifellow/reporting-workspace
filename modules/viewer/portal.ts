/**
 * The body-level box OHIF's popovers portal into (tooltips, menus, dialogs, selects).
 *
 * It carries the viewer's scope class, so the viewer's styles (OHIF's scoped CSS and the workspace's
 * OHIF look, `modules/ohifext/look.scss`) reach portalled content the way they reach the viewer, and
 * the host page's own menus and dialogs stay out of their reach. One box serves every viewer on the
 * page and outlives them: a viewer that unmounts leaves no popover behind.
 */
import { setPortalContainer } from "@ohif/ui-next";

/** Attribute that marks the box, so a remount finds it rather than adding a second. */
const PORTAL_ATTRIBUTE = "data-ohif-portal";

/**
 * Makes sure the portal box exists and OHIF portals into it.
 *
 * @param scopeClass - The viewer root class (`config.yaml` `scopeClass`), put on the box.
 * @returns The box, a direct child of `<body>`.
 */
export const ensurePortalContainer = (scopeClass: string): HTMLElement => {
  const existing = document.body.querySelector<HTMLElement>(
    `:scope > [${PORTAL_ATTRIBUTE}]`,
  );
  const container = existing ?? document.createElement("div");
  if (!existing) {
    container.setAttribute(PORTAL_ATTRIBUTE, "");
    container.className = scopeClass;
    document.body.appendChild(container);
  }
  setPortalContainer(container);
  return container;
};
