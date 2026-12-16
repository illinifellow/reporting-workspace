/**
 * @file A realistic four-pane tree for the dock's own tests: a list beside a wide pane beside a
 * column of two, with the shares a reading workstation uses. The dock knows no product, so its
 * tests own their fixture rather than reading a product's configuration.
 */
import type { DockState } from "@/modules/dock/types";

/** Worklist | viewer | col[structured, report]. */
export const FOUR_PANE_TREE: DockState = {
  root: {
    kind: "split",
    id: "split-root",
    direction: "row",
    children: [
      {
        kind: "leaf",
        id: "leaf-worklist",
        size: 0.21,
        panels: ["worklist"],
        activePanel: "worklist",
      },
      {
        kind: "leaf",
        id: "leaf-viewer-main",
        size: 0.48,
        panels: ["viewer:main"],
        activePanel: "viewer:main",
      },
      {
        kind: "split",
        id: "split-form",
        direction: "col",
        size: 0.31,
        children: [
          {
            kind: "leaf",
            id: "leaf-form",
            size: 0.55,
            panels: ["form"],
            activePanel: "form",
          },
          {
            kind: "leaf",
            id: "leaf-report",
            size: 0.45,
            panels: ["report"],
            activePanel: "report",
          },
        ],
      },
    ],
  },
};
