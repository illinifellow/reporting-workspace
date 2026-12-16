/**
 * @file The dock's words, for the suites that mount it.
 *
 * The dock resolves no copy of its own — every line it shows arrives as
 * {@link DockRootProps.copy} — so a suite has to supply one. These are the product's own
 * English lines (`pages/strings.yaml`), which is what lets a case query a control by the
 * name a reader would hear.
 */

import type { DockCopy } from "@/modules/dock/types";

/** The English copy, matching what `pages/index` hands the dock. */
export const DOCK_COPY: DockCopy = {
  dragToMove: "Drag to move this panel",
  dragToMoveHint:
    "Drag to move this panel; double-click the header to minify it to a rail",
  minifyPane: "Minify panel",
  minifyPaneHint:
    "Minify this panel to a thin rail on the edge to reclaim space; click its rail to restore it.",
  restorePane: "Restore panel",
  restorePaneHint: "Restore this panel to its place",
  railHint: "Click to restore this panel; drag to move it elsewhere",
};
