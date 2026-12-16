/**
 * Rearrangements of the dock ordered by the host rather than dragged: swap two panes, resize a
 * pane to a share or by a share along an axis, fill the dock with one pane, restore every pane.
 *
 * Pure functions over the layout tree, like the rest of the layout model; the dock applies them
 * for a {@link DockCommand} and announces the result as a reader's own change.
 */
import {
  collapsePanel,
  collectLeaves,
  expandPanel,
  normalize,
} from "@/modules/dock/layoutModel";
import type {
  DockFloor,
  DockNode,
  DockSplit,
  PanelId,
  SplitDirection,
} from "@/modules/dock/types";

/** The least and most share a resize leaves a pane, so it never vanishes or swallows the rest. */
const SHARE_BOUNDS = { min: 0.08, max: 0.92 } as const;

/**
 * Exchanges the places of two panes: each takes the other's leaf, size and fold.
 *
 * @param root - Current tree root.
 * @param panelId - One pane.
 * @param otherPanelId - The other pane.
 * @returns A new tree; the same tree when either pane is not docked or both are the same.
 */
export const swapPanels = (
  root: DockNode,
  panelId: PanelId,
  otherPanelId: PanelId,
): DockNode => {
  const docked = new Set(collectLeaves(root).flatMap((leaf) => leaf.panels));
  if (
    panelId === otherPanelId ||
    !docked.has(panelId) ||
    !docked.has(otherPanelId)
  )
    return root;
  const swap = (id: PanelId) =>
    id === panelId ? otherPanelId : id === otherPanelId ? panelId : id;
  const visit = (node: DockNode): DockNode =>
    node.kind === "leaf"
      ? {
          ...node,
          panels: node.panels.map(swap),
          activePanel: swap(node.activePanel),
        }
      : { ...node, children: node.children.map(visit) };
  return visit(root);
};

/**
 * The splits from the root down to the leaf holding a pane, each with the index of the child the
 * path takes.
 *
 * @param node - Subtree to search.
 * @param panelId - The pane.
 * @returns The path, root first; empty when the pane is not docked or the root is its leaf.
 */
const pathTo = (
  node: DockNode,
  panelId: PanelId,
): { split: DockSplit; index: number }[] | null => {
  if (node.kind === "leaf") return node.panels.includes(panelId) ? [] : null;
  for (const [index, child] of node.children.entries()) {
    const rest = pathTo(child, panelId);
    if (rest) return [{ split: node, index }, ...rest];
  }
  return null;
};

/**
 * Sets or changes a pane's share of the split it is resized in: the deepest split above it along
 * `axis` (any axis when absent) whose children it can trade space with. The other children of
 * that split keep their proportions among themselves.
 *
 * @param root - Current tree root.
 * @param panelId - The pane.
 * @param change - `axis` (`row` resizes the width, `col` the height), and `share` (the new share,
 *   0..1) or `delta` (added to the current share, negative shrinks). `share` wins when both come.
 * @param floor - Smallest share a pane may hold, re-applied after the change.
 * @returns A new tree; the same tree when the pane is not docked, no split fits or nothing changes.
 */
export const resizePanel = (
  root: DockNode,
  panelId: PanelId,
  change: { axis?: SplitDirection; share?: number; delta?: number },
  floor: DockFloor,
): DockNode => {
  const step = (pathTo(root, panelId) ?? [])
    .filter(
      ({ split }) =>
        split.children.length > 1 &&
        (!change.axis || split.direction === change.axis),
    )
    .at(-1);
  if (!step) return root;
  const { split, index } = step;
  const sizes = split.children.map(
    (child) => child.size ?? 1 / split.children.length,
  );
  const current = sizes[index];
  const wanted = change.share ?? current + (change.delta ?? 0);
  const target = Math.min(SHARE_BOUNDS.max, Math.max(SHARE_BOUNDS.min, wanted));
  if (Math.abs(target - current) < 1e-3) return root;
  const othersBefore = 1 - current;
  const othersAfter = 1 - target;
  const others = sizes.length - 1;
  const next = sizes.map((size, childIndex) =>
    childIndex === index
      ? target
      : othersBefore > 1e-6
        ? (size / othersBefore) * othersAfter
        : othersAfter / others,
  );
  const visit = (node: DockNode): DockNode =>
    node.kind === "leaf"
      ? node
      : node.id === split.id
        ? {
            ...node,
            children: node.children.map((child, childIndex) => ({
              ...child,
              size: next[childIndex],
            })),
          }
        : { ...node, children: node.children.map(visit) };
  return normalize(visit(root), floor);
};

/**
 * Fills the dock with one pane: it is restored when minified and every other pane is minified
 * to its rail in place, so {@link restoreAll} brings the arrangement back.
 *
 * @param root - Current tree root.
 * @param panelId - The pane to keep.
 * @returns A new tree; the same tree when the pane is not docked.
 */
export const maximizePanel = (root: DockNode, panelId: PanelId): DockNode => {
  const leaves = collectLeaves(root);
  if (!leaves.some((leaf) => leaf.panels.includes(panelId))) return root;
  return leaves
    .flatMap((leaf) => leaf.panels)
    .filter((id) => id !== panelId)
    .reduce((tree, id) => collapsePanel(tree, id), expandPanel(root, panelId));
};

/**
 * Restores every minified pane to its place and size.
 *
 * @param root - Current tree root.
 * @returns A new tree with no leaf collapsed.
 */
export const restoreAll = (root: DockNode): DockNode =>
  collectLeaves(root)
    .filter((leaf) => leaf.collapsed)
    .flatMap((leaf) => leaf.panels)
    .reduce((tree, id) => expandPanel(tree, id), root);
