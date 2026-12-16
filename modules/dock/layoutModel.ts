/**
 * @file workstation/dock/layoutModel — the pure, immutable layout algebra for the
 * dock engine. Every function here takes a {@link DockNode}/{@link DockState} and
 * returns a brand-new value, never mutating its input, so the render layer can
 * treat layout state as ordinary immutable React state and so the whole model is
 * trivially unit-testable in isolation from the DOM.
 *
 * Responsibilities: locate leaves, apply a drag-drop (edge-split a leaf,
 * restore-and-dock a collapsed rail, or split the
 * whole tree at an outer edge), remove a panel, resize a split (rail-aware), collapse
 * a pane in place to a rail and restore it, reconcile a (possibly stale/persisted)
 * tree against the set of panels currently present, and — the keystone —
 * {@link normalize}, which collapses empty leaves and single-child splits, merges
 * nested same-direction splits, and renormalizes every split's size fractions to
 * sum to ~1.
 *
 * ONE PANE PER LEAF: there is NO tab stacking. A leaf holds exactly one panel, and
 * the only way to place a pane beside another is an edge split — so the model never
 * appends a panel into an existing leaf, and every move creates a fresh single-pane
 * leaf.
 *
 * COLLAPSE MODEL (position-preserving): a minified pane keeps its leaf IN PLACE,
 * flagged {@link DockLeaf.collapsed}; the leaf keeps its exact position and split
 * fraction and renders as a thin rail, its siblings reflowing into the freed space.
 * Restoring clears the flag, returning the pane to the identical slot and size —
 * neighbours never reorder. Because a collapsed rail is fixed-width, the resize
 * algebra treats it as a rigid pass-through between the live panes on either side.
 *
 * Key dependencies: the dock type vocabulary in {@link ./types}. No React, no DOM.
 */
import {
  DOCK_TUNING,
  type DockDropTarget,
  type DockFloor,
  type DockLeaf,
  type DockNode,
  type DockSplit,
  type DockState,
  type DropEdge,
  type PanelId,
  type SplitDirection,
} from "@/modules/dock/types";

/**
 * Per-session-load random token woven into every generated node id. Critical for
 * correctness across persistence: a restored tree carries ids minted in an EARLIER
 * session, while this session's counter restarts at 0 — without a session-unique
 * token a freshly-created node could be handed an id (`leaf-9`) that already exists
 * in the restored tree, producing duplicate React keys. Different token per module
 * load ⇒ new ids can never collide with restored ones.
 */
const SESSION_NODE_ID_TOKEN = `${Date.now().toString(36)}${Math.random()
  .toString(36)
  .slice(2, 8)}`;

/**
 * Monotonic counter backing {@link createNodeId}. Module-scoped so ids are unique
 * within a session; combined with {@link SESSION_NODE_ID_TOKEN} they are also unique
 * across sessions.
 */
let nodeIdCounter = 0;

/**
 * Mints a session-unique node id with a role prefix (`"leaf"` / `"split"`).
 *
 * @param kind - Node role, used only to make ids human-legible in devtools.
 * @returns A session-unique id string that never collides with a restored id.
 */
const createNodeId = (kind: DockNode["kind"]): string => {
  nodeIdCounter += 1;
  return `${kind}-${SESSION_NODE_ID_TOKEN}-${nodeIdCounter}`;
};

/**
 * Creates a fresh {@link DockLeaf} holding the given panels.
 *
 * The active panel defaults to the first panel (or `""` for an empty leaf, a
 * transient shape {@link normalize} removes).
 *
 * @param panels - Panels to place in the leaf (a single id, or empty transiently).
 * @param activePanel - Optional explicit active panel; defaults to the first.
 * @returns A new leaf node.
 */
export const createLeaf = (
  panels: PanelId[],
  activePanel?: PanelId,
): DockLeaf => ({
  kind: "leaf",
  id: createNodeId("leaf"),
  panels: [...panels],
  activePanel: activePanel ?? panels[0] ?? "",
});

/**
 * Creates a fresh {@link DockSplit}, stamping each child with its own
 * {@link DockNode.size} fraction (no parallel array).
 *
 * When sizes are omitted or mismatched in length, children are sized equally. The
 * returned split is not normalized — callers that need collapsing/merging pass the
 * result through {@link normalize}.
 *
 * @param direction - Layout axis of the split.
 * @param children - Child nodes in visual order (must be non-empty).
 * @param sizes - Optional per-child fractions; defaults to equal fractions.
 * @returns A new split node whose children each carry a normalized `size`.
 * @throws When `children` is empty (a split must hold at least one child).
 */
export const createSplit = (
  direction: SplitDirection,
  children: DockNode[],
  sizes?: number[],
): DockSplit => {
  if (children.length === 0)
    throw new Error("[dock] createSplit requires at least one child");
  const resolvedSizes =
    sizes && sizes.length === children.length
      ? sizes
      : children.map(() => 1 / children.length);
  return {
    kind: "split",
    id: createNodeId("split"),
    direction,
    children: withChildSizes(children, resolvedSizes),
  };
};

/**
 * Rescales a list of size fractions so they sum to exactly 1, discarding anything that
 * is not a usable share first.
 *
 * NOTHING NEGATIVE, NOTHING INFINITE, EVER LEAVES HERE. A negative or `NaN` fraction
 * reaching a split is a pane with a negative width and every neighbour's arithmetic
 * poisoned after it, and it survived because the old rescale only checked the SUM: a
 * `-0.5` beside a `1.5` sums to a healthy 1 and came straight back out negative. Every
 * value that is not a finite, non-negative number is therefore floored to zero before
 * the total is taken, and a set with nothing positive left in it falls back to equal
 * shares. Found by the seeded sweep in `test/layoutFuzz`.
 *
 * @param sizes - Raw, possibly unusable fractions.
 * @returns Finite, non-negative fractions summing to ~1, aligned to the input order.
 */
const normalizeSizeFractions = (sizes: number[]): number[] => {
  const usable = sizes.map((value) =>
    Number.isFinite(value) && value > 0 ? value : 0,
  );
  const total = usable.reduce((sum, value) => sum + value, 0);
  if (total <= 0) return sizes.map(() => 1 / sizes.length);
  return usable.map((value) => value / total);
};

/**
 * One floor per child of a split, in child order.
 *
 * @param split - The split whose children are floored.
 * @param floor - One floor for every child, or a rule asked per split.
 * @returns A floor for each child; a rule answering the wrong length is padded from
 *   the engine's own default rather than left short.
 */
export const childFloors = (split: DockSplit, floor: DockFloor): number[] => {
  if (typeof floor === "number") return split.children.map(() => floor);
  const answer = floor(split);
  return split.children.map((_, index) =>
    Number.isFinite(answer[index]) && answer[index] >= 0
      ? answer[index]
      : DOCK_TUNING.floor,
  );
};

/**
 * Reads one child's floor out of a scalar or a per-child list.
 *
 * @param floors - One floor for every child, or a list in child order.
 * @param index - Which child.
 * @returns That child's floor.
 */
const floorAt = (floors: number | readonly number[], index: number): number =>
  typeof floors === "number" ? floors : (floors[index] ?? 0);

/**
 * Raises every share below its own floor up to it, taking what that costs from the
 * shares above their floor in proportion to their room above it.
 *
 * A drop halves the target, and `normalize` multiplies that halving through when the new
 * split flattens into a parent of the same direction — so six nested drops in one
 * direction reach 0.5^6, a pane two pixels wide. The redistribution is proportional
 * rather than equal so the arrangement the reader built is preserved as far as the floors
 * allow. `sizes` must already sum to 1; the result does too, and a second pass changes
 * nothing.
 *
 * FLOORS DIFFER PER CHILD because a pane may declare a minimum of its own
 * ({@link DockPanelDescriptor.min}); the dock converts that to a share before it gets
 * here. When the floors sum to 1 or more the split cannot afford them all, and the
 * shares become the floors scaled PROPORTIONALLY to sum to 1 — every pane keeps its
 * declared minimum's weight relative to the others. With one floor for every child that
 * is exactly equal shares.
 *
 * @param sizes - Shares summing to ~1, in child order.
 * @param floors - Smallest share each child may hold, in child order.
 * @returns Shares summing to ~1, none below its floor; proportional floors when the
 *   split cannot afford them all.
 */
const applyFloor = (sizes: number[], floors: readonly number[]): number[] => {
  if (sizes.length === 0) return sizes;
  const total = floors.reduce((sum, floor) => sum + floor, 0);
  if (total >= 1) return floors.map((floor) => floor / total);
  const deficit = sizes.reduce(
    (sum, size, index) => sum + Math.max(0, floorAt(floors, index) - size),
    0,
  );
  if (deficit <= 0) return sizes;
  const room = sizes.reduce(
    (sum, size, index) => sum + Math.max(0, size - floorAt(floors, index)),
    0,
  );
  // Unreachable while the shares sum to 1 (nothing can be short of a floor when nothing
  // is above one), kept so the division below can never be by zero.
  if (room <= 0) return sizes.map(() => 1 / sizes.length);
  return sizes.map((size, index) => {
    const floor = floorAt(floors, index);
    return size < floor ? floor : size - (deficit * (size - floor)) / room;
  });
};

/**
 * Stamps each child with its own {@link DockNode.size}, taken from the aligned `sizes`
 * (renormalized to sum to ~1). The single place child sizes are written, so the
 * per-child-size invariant lives in one spot.
 *
 * @param children - Child nodes in visual order.
 * @param sizes - Per-child fractions, aligned to `children`.
 * @returns New child nodes, each carrying a normalized `size`.
 */
const withChildSizes = (children: DockNode[], sizes: number[]): DockNode[] => {
  const normalized = normalizeSizeFractions(sizes);
  return children.map((child, index) => ({
    ...child,
    size: normalized[index],
  }));
};

/**
 * Reads a child's own size fraction, defaulting to an equal share of `siblingCount`
 * when absent (a hand-built node that never passed through {@link withChildSizes}).
 *
 * @param node - The child node whose size is read.
 * @param siblingCount - Number of children in the parent split (the equal-share base).
 * @returns The child's size fraction.
 */
const readChildSize = (node: DockNode, siblingCount: number): number =>
  node.size ?? 1 / siblingCount;

/**
 * Builds a neutral fallback arrangement: one leaf per panel in a single row, equal
 * shares. The dock's last resort when it is handed nothing better — which
 * arrangement an untouched surface opens with is the host's business, supplied as
 * `fallback` to {@link reconcileLayout}.
 *
 * @param panels - Panel ids to lay out, left to right.
 * @param floor - Smallest share a pane may hold.
 * @returns A normalized {@link DockState} holding exactly those panels.
 */
const createRow = (panels: PanelId[], floor: DockFloor): DockState => {
  if (panels.length === 0) return { root: createLeaf([]) };
  const leaves = panels.map((panelId) => createLeaf([panelId]));
  const root = leaves.length === 1 ? leaves[0] : createSplit("row", leaves);
  return { root: normalize(root, floor) };
};

/**
 * Structural guard validating that an arbitrary parsed value is a dock node.
 *
 * Recursively checks the leaf/split discriminants and their required fields, so a
 * truncated, hand-edited, or schema-drifted value is rejected as corrupt rather than
 * built into a broken tree. Pure — no DOM, no storage — so it is the single canonical
 * shape guard shared by the persistence layer and the shipped-default loader.
 *
 * Each split child must carry a numeric {@link DockNode.size} (the per-child size model).
 * This is also what SELF-HEALS a stored layout written in the OLD shape — a split with a
 * parallel `sizes: number[]` array and children lacking `size` — which fails here and is
 * rejected, so the persistence layer falls back to the shipped default (which then
 * re-persists in the current shape on the next save), rather than crashing on a stale row.
 *
 * @param value - Parsed value to validate.
 * @returns `true` when `value` is a structurally valid {@link DockNode}.
 */
export const isValidDockNode = (value: unknown): value is DockNode => {
  if (!value || typeof value !== "object") return false;
  const node = value as Record<string, unknown>;
  if (node.kind === "leaf")
    return (
      Array.isArray(node.panels) &&
      node.panels.every((panel) => typeof panel === "string") &&
      typeof node.id === "string" &&
      typeof node.activePanel === "string"
    );
  if (node.kind === "split")
    return (
      typeof node.id === "string" &&
      (node.direction === "row" || node.direction === "col") &&
      Array.isArray(node.children) &&
      node.children.length > 0 &&
      node.children.every((child) => {
        const size = (child as { size?: unknown }).size;
        // A size that is not a finite, non-negative number is not a share of anything:
        // a stored tree carrying one is corrupt and heals back to the default rather
        // than rendering a pane with a negative width.
        return (
          isValidDockNode(child) &&
          typeof size === "number" &&
          Number.isFinite(size) &&
          size >= 0
        );
      })
    );
  return false;
};

/**
 * Parses an arbitrary value into a valid {@link DockState}, or `null` when it is
 * unusable. Only the `{ root }` wrapper is accepted; a bare root node is rejected.
 *
 * Shared by the persistence layer (validating a restored row) and the shipped-default
 * loader `@/modules/workstation/config` (validating each mode's declared tree), so
 * both are held to the exact same shape guard.
 *
 * @param parsed - The parsed value (from a stored row or the config file).
 * @returns The dock state, or `null` when the value is corrupt.
 */
export const parseDockState = (parsed: unknown): DockState | null => {
  if (!parsed || typeof parsed !== "object") return null;
  const candidate = parsed as Record<string, unknown>;
  if (!isValidDockNode(candidate.root)) return null;
  return { root: candidate.root };
};

/**
 * Walks the tree and returns the leaf that currently contains a panel.
 *
 * @param root - Root node to search.
 * @param panelId - Panel to locate.
 * @returns The containing leaf, or `null` when no leaf holds the panel.
 */
export const findLeafContaining = (
  root: DockNode,
  panelId: PanelId,
): DockLeaf | null => {
  if (root.kind === "leaf") return root.panels.includes(panelId) ? root : null;
  for (const child of root.children) {
    const found = findLeafContaining(child, panelId);
    if (found) return found;
  }
  return null;
};

/**
 * Walks the tree and returns the leaf with a given id.
 *
 * @param root - Root node to search.
 * @param leafId - Leaf id to locate.
 * @returns The matching leaf, or `null` when absent.
 */
export const findLeafById = (
  root: DockNode,
  leafId: string,
): DockLeaf | null => {
  if (root.kind === "leaf") return root.id === leafId ? root : null;
  for (const child of root.children) {
    const found = findLeafById(child, leafId);
    if (found) return found;
  }
  return null;
};

/**
 * Collects every panel id present anywhere in the tree, in document order.
 *
 * @param root - Root node to scan.
 * @returns All panel ids currently docked.
 */
export const collectPanelIds = (root: DockNode): PanelId[] => {
  if (root.kind === "leaf") return [...root.panels];
  return root.children.flatMap((child) => collectPanelIds(child));
};

/**
 * Collects every leaf in the tree, in document order.
 *
 * @param root - Root node to scan.
 * @returns All leaves.
 */
export const collectLeaves = (root: DockNode): DockLeaf[] => {
  if (root.kind === "leaf") return [root];
  return root.children.flatMap((child) => collectLeaves(child));
};

/**
 * Returns whether the root is the transient "empty dock" leaf (no panels).
 *
 * @param root - Root node to test.
 * @returns `true` when the root is a leaf with no panels.
 */
const isEmptyRoot = (root: DockNode): boolean =>
  root.kind === "leaf" && root.panels.length === 0;

/**
 * Returns a copy of the tree with `panelId` removed from whichever leaf holds it.
 * Leaves emptied by the removal are left in place for {@link normalize} to collapse.
 *
 * @param node - Subtree to rebuild.
 * @param panelId - Panel to strip out.
 * @returns A new subtree without the panel.
 */
const stripPanel = (node: DockNode, panelId: PanelId): DockNode => {
  if (node.kind === "leaf") {
    if (!node.panels.includes(panelId)) return node;
    const panels = node.panels.filter((id) => id !== panelId);
    return {
      ...node,
      panels,
      activePanel:
        node.activePanel === panelId ? (panels[0] ?? "") : node.activePanel,
    };
  }
  return {
    ...node,
    children: node.children.map((child) => stripPanel(child, panelId)),
  };
};

/**
 * Returns a copy of the tree in which a target leaf is replaced by a split that
 * places `newNode` on the given edge of it.
 *
 * @param node - Subtree to rebuild.
 * @param leafId - Id of the leaf being split.
 * @param newNode - Node to place beside the target leaf.
 * @param position - Edge to place `newNode` on.
 * @returns A new subtree with the target leaf split.
 */
const splitLeaf = (
  node: DockNode,
  leafId: string,
  newNode: DockNode,
  position: DropEdge,
): DockNode => {
  if (node.kind === "leaf") {
    if (node.id !== leafId) return node;
    const direction: SplitDirection =
      position === "left" || position === "right" ? "row" : "col";
    const placeFirst = position === "left" || position === "top";
    const children = placeFirst ? [newNode, node] : [node, newNode];
    const split = createSplit(direction, children, [0.5, 0.5]);
    // THE REPLACEMENT INHERITS THE LEAF'S OWN SHARE. A node carrying no `size` is read
    // by `normalize` as an equal share of its parent (`readChildSize`), so a split
    // standing in for a leaf that held a different share moved every sibling in that
    // parent. Measured: dropping the report pane on the viewer's left edge widened the
    // worklist 376px → 438px and the pane beside it 556px → 646px, neither of them
    // touched by the gesture.
    return node.size === undefined ? split : { ...split, size: node.size };
  }
  return {
    ...node,
    children: node.children.map((child) =>
      splitLeaf(child, leafId, newNode, position),
    ),
  };
};

/**
 * Wraps the whole tree in a new split that docks a fresh panel onto one OUTER edge
 * of the dock (the "dock to the far side" gesture).
 *
 * @param root - Current tree root.
 * @param panelId - New panel to dock at the edge.
 * @param edge - Outer edge to dock on.
 * @param floor - Smallest share a pane may hold.
 * @param outerEdgeShare - Share the docked pane takes.
 * @returns A new, normalized tree with the panel docked at the edge.
 */
const splitRootEdge = (
  root: DockNode,
  panelId: PanelId,
  edge: DropEdge,
  floor: DockFloor,
  outerEdgeShare: number,
): DockNode => {
  if (isEmptyRoot(root)) return createLeaf([panelId]);
  const direction: SplitDirection =
    edge === "left" || edge === "right" ? "row" : "col";
  const newLeaf = createLeaf([panelId]);
  const placeFirst = edge === "left" || edge === "top";
  const children = placeFirst ? [newLeaf, root] : [root, newLeaf];
  const sizes = placeFirst
    ? [outerEdgeShare, 1 - outerEdgeShare]
    : [1 - outerEdgeShare, outerEdgeShare];
  return normalize(createSplit(direction, children, sizes), floor);
};

/**
 * Where a panel entering the tree should land, as the HOST sees it. The dock knows no
 * pane by name, so a product rule ("this one far left, that one under its neighbour")
 * arrives as this callback. Returning nothing — or a leaf id no longer in the tree —
 * appends the pane at the right end instead.
 *
 * @param panelId - Panel being re-homed.
 * @param root - Layout it is entering (holds at least one leaf).
 * @returns The leaf to split and the edge to split it on, or nothing.
 */
export type DockPlace = (
  panelId: PanelId,
  root: DockNode,
) => { leafId: string; position: DropEdge } | undefined;

/**
 * Inserts a panel that is NOT currently in the tree where `place` says, or appended at
 * the right end, or as the sole leaf of an empty tree. The single insertion primitive
 * shared by reconciliation.
 *
 * @param root - Current tree root.
 * @param panelId - Panel to insert.
 * @param place - Host rule for where it lands; omitted, it is appended.
 * @returns A new, normalized tree containing the panel.
 */
const insertPanel = (
  root: DockNode,
  panelId: PanelId,
  floor: DockFloor,
  place?: DockPlace,
): DockNode => {
  if (isEmptyRoot(root)) return createLeaf([panelId]);
  const asked = place?.(panelId, root);
  const { leafId, position } =
    asked && findLeafById(root, asked.leafId) ? asked : appendTarget(root);
  return normalize(
    splitLeaf(root, leafId, createLeaf([panelId]), position),
    floor,
  );
};

/**
 * The split holding a node, and the node's index in it.
 *
 * @param node - Tree to search.
 * @param nodeId - Id of the node wanted.
 * @returns The parent split and index, or `null` for the root or an absent id.
 */
const findParent = (
  node: DockNode,
  nodeId: string,
): { split: DockSplit; index: number } | null => {
  if (node.kind === "leaf") return null;
  const index = node.children.findIndex((child) => child.id === nodeId);
  if (index >= 0) return { split: node, index };
  for (const child of node.children) {
    const found = findParent(child, nodeId);
    if (found) return found;
  }
  return null;
};

/**
 * Replaces any node by id with a split placing `newNode` on one edge of it; the split takes the
 * replaced node's share.
 *
 * @param node - Subtree to rebuild.
 * @param targetId - Node to split beside.
 * @param newNode - Node to place.
 * @param position - Edge of the target it lands on.
 * @returns The rebuilt subtree.
 */
const splitBeside = (
  node: DockNode,
  targetId: string,
  newNode: DockNode,
  position: DropEdge,
): DockNode => {
  if (node.id === targetId) {
    const direction: SplitDirection =
      position === "left" || position === "right" ? "row" : "col";
    const placeFirst = position === "left" || position === "top";
    const target = { ...node };
    delete target.size;
    const split = createSplit(
      direction,
      placeFirst ? [newNode, target] : [target, newNode],
    );
    return node.size === undefined ? split : { ...split, size: node.size };
  }
  if (node.kind === "leaf") return node;
  return {
    ...node,
    children: node.children.map((child) =>
      splitBeside(child, targetId, newNode, position),
    ),
  };
};

/**
 * Puts back a panel that left the tree, as `memory` last held it: beside its nearest sibling
 * still present, with its own share of that split and its collapsed flag.
 *
 * @param root - Tree without the panel.
 * @param panelId - Panel to put back.
 * @param memory - An earlier tree holding the panel.
 * @param floor - Smallest share a pane may hold.
 * @returns The tree with the panel, or `null` when `memory` lacks it, `root` already holds it, or
 *   none of its memory siblings is in `root`.
 */
export const restorePanel = (
  root: DockNode,
  panelId: PanelId,
  memory: DockNode,
  floor: DockFloor = DOCK_TUNING.floor,
): DockNode | null => {
  const remembered = findLeafContaining(memory, panelId);
  if (!remembered || findLeafContaining(root, panelId) || isEmptyRoot(root))
    return null;
  const leafIds = new Set(collectLeaves(root).map(({ id }) => id));
  const leaf: DockLeaf = {
    ...remembered,
    id: leafIds.has(remembered.id) ? createLeaf([panelId]).id : remembered.id,
  };
  delete leaf.size;
  const rootPanels = collectPanelIds(root);
  // Nearest present sibling first; a split with none present hands the search to its own parent.
  for (
    let parent = findParent(memory, remembered.id);
    parent;
    parent = findParent(memory, parent.split.id)
  ) {
    const { split, index } = parent;
    const share = split.children[index].size;
    const order = [
      ...split.children.slice(index + 1).map((node) => ({ node, after: true })),
      ...split.children
        .slice(0, index)
        .reverse()
        .map((node) => ({ node, after: false })),
    ];
    for (const { node, after } of order) {
      const siblingPanels = new Set(collectPanelIds(node));
      const present = rootPanels.find((id) => siblingPanels.has(id));
      if (!present) continue;
      // Beside the whole sibling as it stands now: the highest node holding nothing but its panels.
      let target: DockNode = findLeafContaining(root, present) as DockLeaf;
      for (
        let up = findParent(root, target.id);
        up;
        up = findParent(root, up.split.id)
      ) {
        if (!collectPanelIds(up.split).every((id) => siblingPanels.has(id)))
          break;
        target = up.split;
      }
      const position: DropEdge =
        split.direction === "row"
          ? after
            ? "left"
            : "right"
          : after
            ? "top"
            : "bottom";
      const placed = normalize(
        splitBeside(root, target.id, leaf, position),
        floor,
      );
      const home = findParent(placed, leaf.id);
      if (
        !home ||
        home.split.direction !== split.direction ||
        share === undefined
      )
        return placed;
      // THE SHARE IS TAKEN AGAINST THE NEIGHBOURS THAT ARE HERE. In memory the pane shared
      // its split with siblings some of which may be absent now; its share of the present
      // ones is its memory share over theirs and its own, so a pane shown again beside one
      // neighbour takes back the proportion it had with that neighbour.
      const homePanels = new Set(
        home.split.children.flatMap((child, childIndex) =>
          childIndex === home.index ? [] : collectPanelIds(child),
        ),
      );
      const presentSiblings = split.children.reduce(
        (sum, child, childIndex) =>
          childIndex !== index &&
          collectPanelIds(child).some((id) => homePanels.has(id))
            ? sum + (child.size ?? 0)
            : sum,
        0,
      );
      const own =
        presentSiblings > 0 ? share / (share + presentSiblings) : share;
      // THE OTHERS KEEP THEIR PROPORTIONS FROM BEFORE THE PANE CAME BACK. Placing it split
      // its neighbour in two, so the neighbour's halved size is not its own: each child is
      // sized from the share it held in `root`, scaled into what the pane leaves free.
      const before = (child: DockNode): number =>
        (child.kind === "leaf"
          ? findLeafById(root, child.id)
          : findSplitById(root, child.id)
        )?.size ??
        child.size ??
        0;
      const others = home.split.children.reduce(
        (sum, child, childIndex) =>
          childIndex === home.index ? sum : sum + before(child),
        0,
      );
      const resized = (node: DockNode): DockNode =>
        node.kind === "leaf"
          ? node
          : node.id === home.split.id
            ? {
                ...node,
                children: node.children.map((child, childIndex) => ({
                  ...child,
                  size:
                    childIndex === home.index
                      ? own
                      : others > 0
                        ? (before(child) * (1 - own)) / others
                        : (1 - own) / (node.children.length - 1),
                })),
              }
            : { ...node, children: node.children.map(resized) };
      return normalize(resized(placed), floor);
    }
  }
  return null;
};

/**
 * Puts back every panel `memory` holds that `root` does not, in `memory`'s order.
 *
 * @param root - Current tree.
 * @param memory - An earlier tree.
 * @param floor - Smallest share a pane may hold.
 * @returns `root` with the absent panels restored; `root` itself when none is absent.
 */
export const restoreAbsentPanels = (
  root: DockNode,
  memory: DockNode,
  floor: DockFloor = DOCK_TUNING.floor,
): DockNode => {
  const present = new Set(collectPanelIds(root));
  return collectPanelIds(memory)
    .filter((panelId) => !present.has(panelId))
    .reduce(
      (next, panelId) => restorePanel(next, panelId, memory, floor) ?? next,
      root,
    );
};

/**
 * Removes a panel from the tree entirely and collapses whatever it emptied.
 *
 * @param root - Current tree root.
 * @param panelId - Panel to remove.
 * @param floor - Smallest share a pane may hold; the engine's default when omitted.
 * @returns A new, normalized tree without the panel.
 */
export const removePanel = (
  root: DockNode,
  panelId: PanelId,
  floor: DockFloor = DOCK_TUNING.floor,
): DockNode => normalize(stripPanel(root, panelId), floor);

/**
 * Returns a copy of the tree with a leaf's {@link DockLeaf.collapsed} flag set,
 * leaving everything else — its panel, its place, and every split fraction —
 * untouched. Restoring drops the flag entirely so an expanded leaf is byte-identical
 * to one that was never collapsed.
 *
 * @param node - Subtree to rebuild.
 * @param leafId - Id of the leaf whose flag changes.
 * @param collapsed - New collapsed state.
 * @returns A new subtree with the leaf's flag updated.
 */
const setLeafCollapsed = (
  node: DockNode,
  leafId: string,
  collapsed: boolean,
): DockNode => {
  if (node.kind === "leaf") {
    if (node.id !== leafId) return node;
    if (collapsed) return { ...node, collapsed: true };
    const next = { ...node };
    delete next.collapsed;
    return next;
  }
  return {
    ...node,
    children: node.children.map((child) =>
      setLeafCollapsed(child, leafId, collapsed),
    ),
  };
};

/**
 * Minifies the pane holding `panelId` IN PLACE: flags its leaf collapsed so it keeps
 * its slot and fraction but renders as a rail, its siblings reflowing into the freed
 * space. No-op when the panel is not docked, its leaf is already collapsed, or it is
 * the sole root leaf (a lone rail in an empty dock would be pointless).
 *
 * @param root - Current tree root.
 * @param panelId - A panel whose containing leaf should be minified.
 * @returns A new tree with that leaf collapsed.
 */
export const collapsePanel = (root: DockNode, panelId: PanelId): DockNode => {
  if (root.kind === "leaf") return root;
  const leaf = findLeafContaining(root, panelId);
  if (!leaf || leaf.collapsed) return root;
  return setLeafCollapsed(root, leaf.id, true);
};

/**
 * Restores the minified pane holding `panelId`: clears its collapsed flag so it
 * returns to the exact place and size it had. No-op when the panel is not docked or
 * its leaf is not collapsed.
 *
 * @param root - Current tree root.
 * @param panelId - A panel whose containing leaf should be restored.
 * @returns A new tree with that leaf expanded.
 */
export const expandPanel = (root: DockNode, panelId: PanelId): DockNode => {
  const leaf = findLeafContaining(root, panelId);
  if (!leaf || !leaf.collapsed) return root;
  return setLeafCollapsed(root, leaf.id, false);
};

/**
 * Applies a resolved drag-drop to the tree: relocates the dragged pane to the target.
 *
 * There is NO tabify/stacking; every drop is an edge split (or a rail restore). The
 * dragged pane is first stripped from the tree, then re-homed by the target kind:
 *  - `rail`  — the target rail is RESTORED (expanded) and the dragged pane docked as a
 *    new leaf beside it, so a rail is a real drop target that never buries a pane. The
 *    rail is always ANOTHER pane's: a drop onto the dragged pane's own leaf is
 *    discarded upstream by `isRedundantDrop` (`dock/index`), which
 *    `useDockDrag.resolveDropFor` applies while the pointer is still moving, so the
 *    overlay never even offers it and this function never receives it;
 *  - `leaf`  — an EDGE split off the target leaf (if that leaf happens to be a rail it
 *    is expanded first, so a split never lands against a strip);
 *  - `edge`  — docked to the dock's outer edge by splitting the whole tree.
 *
 * The result is normalized. Never throws: a target leaf that vanished between hover
 * and release is handled by the dock root revalidating first, and any remaining edge
 * case falls back to a plain tree insert rather than crashing.
 *
 * @param root - Current tree root.
 * @param panelId - Pane being dragged.
 * @param target - Resolved drop target.
 * @param floor - Smallest share a pane may hold: one floor for every child, or a rule asked per
 *   split; default `DOCK_TUNING.floor`.
 * @param outerEdgeShare - Share a pane dropped on an outer edge takes; default
 *   `DOCK_TUNING.outerEdgeShare`.
 * @returns A new, normalized tree reflecting the drop.
 */
export const applyDrop = (
  root: DockNode,
  panelId: PanelId,
  target: DockDropTarget,
  floor: DockFloor = DOCK_TUNING.floor,
  outerEdgeShare: number = DOCK_TUNING.outerEdgeShare,
): DockNode => {
  const stripped = removePanel(root, panelId, floor);
  if (isEmptyRoot(stripped)) return createLeaf([panelId]);
  if (target.kind === "edge")
    return splitRootEdge(stripped, panelId, target.edge, floor, outerEdgeShare);
  // Expand the target leaf first when it is a rail, so the drop never lands against a
  // collapsed strip — a drop must never leave the dropped pane, or the pane it landed
  // against, hidden behind one.
  const targetLeaf = findLeafById(stripped, target.leafId);
  const base = targetLeaf?.collapsed
    ? setLeafCollapsed(stripped, target.leafId, false)
    : stripped;
  const leaf = findLeafById(base, target.leafId);
  if (!leaf) return insertPanel(base, panelId, floor);
  const position: DropEdge = target.kind === "leaf" ? target.position : "right";
  return normalize(
    splitLeaf(base, target.leafId, createLeaf([panelId]), position),
    floor,
  );
};

/**
 * Returns a copy of the tree with a split's size fractions replaced (renormalized to
 * sum to 1). NEVER throws: a live resize gesture can hand over a stale-length array
 * or an unknown split id, and the correct response is to leave the tree untouched
 * (plus a dev-only warning), not crash.
 *
 * @param root - Current tree root.
 * @param splitId - Split whose sizes change.
 * @param sizes - New per-child fractions; a length mismatch is a safe no-op.
 * @returns A new tree with the split resized, or the tree unchanged.
 */
export const resizeSplit = (
  root: DockNode,
  splitId: string,
  sizes: number[],
): DockNode => {
  const target = findSplitById(root, splitId);
  if (!target) {
    if (process.env.NODE_ENV !== "production")
      console.warn(
        `[dock] resizeSplit: ignoring resize — unknown split id "${splitId}"; layout left unchanged`,
      );
    return root;
  }
  if (sizes.length !== target.children.length) {
    if (process.env.NODE_ENV !== "production")
      console.warn(
        `[dock] resizeSplit: ignoring resize of split "${splitId}" — expected ${target.children.length} sizes, received ${sizes.length}; layout left unchanged`,
      );
    return root;
  }
  return applyResize(root, splitId, sizes);
};

/**
 * Recursively rebuilds the tree, replacing the matching split's sizes.
 *
 * @param node - Subtree to rebuild.
 * @param splitId - Id of the split whose sizes change.
 * @param sizes - New per-child fractions (already length-validated).
 * @returns A new subtree with the target split's sizes replaced.
 */
const applyResize = (
  node: DockNode,
  splitId: string,
  sizes: number[],
): DockNode => {
  if (node.kind === "leaf") return node;
  if (node.id === splitId)
    return { ...node, children: withChildSizes(node.children, sizes) };
  return {
    ...node,
    children: node.children.map((child) => applyResize(child, splitId, sizes)),
  };
};

/**
 * Finds the split node with a given id anywhere in the tree.
 *
 * @param node - Subtree to search.
 * @param splitId - Split id to locate.
 * @returns The matching split, or `null` when no split carries that id.
 */
export const findSplitById = (
  node: DockNode,
  splitId: string,
): DockSplit | null => {
  if (node.kind === "leaf") return null;
  if (node.id === splitId) return node;
  for (const child of node.children) {
    const found = findSplitById(child, splitId);
    if (found) return found;
  }
  return null;
};

/**
 * Normalizes a leaf: guarantees its active panel is one it actually holds.
 *
 * @param leaf - Leaf to normalize.
 * @returns The leaf, with `activePanel` corrected when it had drifted.
 */
const normalizeLeaf = (leaf: DockLeaf): DockLeaf => {
  if (leaf.panels.length === 0) return leaf;
  if (leaf.panels.includes(leaf.activePanel)) return leaf;
  return { ...leaf, activePanel: leaf.panels[0] };
};

/**
 * Canonicalizes a layout tree so it is minimal and well-formed: normalizes children;
 * drops empty leaves; collapses single-child splits; flattens nested same-direction
 * splits (multiplying through fractions); and renormalizes sizes to sum to ~1. An
 * entirely emptied tree collapses to a single empty leaf. Idempotent.
 *
 * @param node - Tree (or subtree) to canonicalize.
 * @param floor - Smallest share a child may hold after flattening: one floor for every child, or
 *   a rule asked per split; default `DOCK_TUNING.floor`.
 * @returns A new, canonical equivalent tree.
 */
export const normalize = (
  node: DockNode,
  floor: DockFloor = DOCK_TUNING.floor,
): DockNode => {
  if (node.kind === "leaf") return normalizeLeaf(node);
  const entries = node.children.map((child) => ({
    child: normalize(child, floor),
    size: readChildSize(child, node.children.length),
  }));
  const kept = entries.filter(
    (entry) =>
      !(entry.child.kind === "leaf" && entry.child.panels.length === 0),
  );
  const flattened: { child: DockNode; size: number }[] = [];
  for (const entry of kept) {
    if (
      entry.child.kind === "split" &&
      entry.child.direction === node.direction
    ) {
      const inner = entry.child;
      inner.children.forEach((innerChild) =>
        flattened.push({
          child: innerChild,
          size: entry.size * readChildSize(innerChild, inner.children.length),
        }),
      );
    } else flattened.push(entry);
  }
  if (flattened.length === 0) return createLeaf([]);
  if (flattened.length === 1) {
    // A split collapsing to its sole child hands that child UP a level: strip its now
    // meaningless size (its parent — if any — re-stamps it; the root carries none).
    const only = { ...flattened[0].child };
    delete only.size;
    return only;
  }
  const flat: DockSplit = {
    kind: "split",
    id: node.id,
    direction: node.direction,
    children: flattened.map((entry) => entry.child),
  };
  return {
    ...flat,
    children: withChildSizes(
      flat.children,
      // The floor is held HERE, where the multiplication that breaks it happens: a new
      // split flattening into a parent of the same direction carries its halving through.
      // The floors are asked for AFTER the flattening, so a rule reading pane minimums
      // sees the children the split actually ends up with.
      applyFloor(
        normalizeSizeFractions(flattened.map((entry) => entry.size)),
        childFloors(flat, floor),
      ),
    ),
  };
};

/**
 * Whether two trees carry the same shares. Structure is assumed identical — the caller
 * compares a tree with its own re-normalization, which never restructures a canonical
 * tree — so a shape mismatch answers `false` rather than throwing.
 *
 * Exists because {@link normalize} always returns fresh split objects, so identity says
 * nothing about whether a floor pass actually moved anything. The tolerance is a share,
 * not a pixel: below it the two arrangements are the same one and committing it would be
 * a render for nothing.
 *
 * @param left - One tree.
 * @param right - The other.
 * @param tolerance - Largest share difference still counted as equal; defaults to
 *   1e-6, a fraction of a pixel on any real split.
 * @returns `true` when every corresponding child's size agrees within `tolerance`.
 */
export const sameShares = (
  left: DockNode,
  right: DockNode,
  tolerance = 1e-6,
): boolean => {
  if (left.kind !== right.kind) return false;
  if (Math.abs((left.size ?? 0) - (right.size ?? 0)) > tolerance) return false;
  if (left.kind === "leaf" || right.kind === "leaf") return true;
  if (left.children.length !== right.children.length) return false;
  return left.children.every((child, index) =>
    sameShares(child, right.children[index], tolerance),
  );
};

/**
 * The dock's own re-homing rule: split the last leaf on its right, i.e. append at the
 * end. Used whenever the host supplies no {@link DockPlace}.
 *
 * @param root - Layout to insert into (must contain at least one leaf).
 * @returns The target leaf id and the edge to split it on.
 */
const appendTarget = (
  root: DockNode,
): { leafId: string; position: DropEdge } => {
  const leaves = collectLeaves(root);
  return { leafId: leaves[leaves.length - 1].id, position: "right" };
};

/**
 * Reconciles a (possibly stale or persisted) layout against the set of panels
 * currently present, so the rendered tree always matches reality. Panels in the tree
 * but no longer present are removed; panels present but missing are inserted where
 * `place` says (appended at the right end when it says nothing). When the incoming
 * tree holds none of the present panels it is discarded for `fallback`, reconciled in
 * turn — and for a neutral row when there is no fallback either. Collapsed flags on
 * surviving leaves are preserved.
 *
 * @param root - Incoming layout root (e.g. restored from persistence).
 * @param presentPanelIds - Panels that must appear in the reconciled layout.
 * @param fallback - Arrangement to start from when nothing in `root` survives; the
 *   host's default. Omitted, a neutral equal-share row is built instead.
 * @param place - Host rule for where an entering panel lands; see {@link DockPlace}.
 * @param floor - Smallest share a pane may hold.
 * @param memory - An earlier tree: an entering panel it holds comes back as it was there
 *   ({@link restorePanel}) before `place` is asked.
 * @returns A normalized {@link DockState} containing exactly the present panels.
 */
export const reconcileLayout = (
  root: DockNode,
  presentPanelIds: PanelId[],
  fallback?: DockNode,
  place?: DockPlace,
  floor: DockFloor = DOCK_TUNING.floor,
  memory?: DockNode,
): DockState => {
  const present = new Set(presentPanelIds);
  const existingIds = collectPanelIds(root);
  const existing = new Set(existingIds);
  const hasAnyPresent = presentPanelIds.some((panelId) =>
    existing.has(panelId),
  );
  if (!hasAnyPresent)
    return fallback
      ? reconcileLayout(
          fallback,
          presentPanelIds,
          undefined,
          place,
          floor,
          memory,
        )
      : createRow(presentPanelIds, floor);
  let next = root;
  for (const panelId of existingIds)
    if (!present.has(panelId)) next = removePanel(next, panelId, floor);
  const treeSet = new Set(collectPanelIds(next));
  for (const panelId of presentPanelIds)
    if (!treeSet.has(panelId)) {
      next =
        (memory && restorePanel(next, panelId, memory, floor)) ||
        insertPanel(next, panelId, floor, place);
      treeSet.add(panelId);
    }
  return { root: normalize(next, floor) };
};

/**
 * Reports whether a subtree holds at least one EXPANDED (non-collapsed) leaf.
 *
 * @param node - Subtree to inspect.
 * @returns `true` when any leaf in the subtree is expanded.
 */
const subtreeHasLivePane = (node: DockNode): boolean =>
  collectLeaves(node).some((leaf) => !leaf.collapsed);

/**
 * Reports whether a node presents a SIZE-FLEXIBLE (live) edge to a divider: a leaf is
 * flexible iff not collapsed (a rail is fixed-width); a split (always perpendicular to
 * its parent's seam post-normalize) is flexible iff any leaf in it is expanded.
 *
 * @param node - Neighbouring node whose facing edge is examined.
 * @returns `true` when that edge can give or take size.
 */
const nodeHasLiveEdge = (node: DockNode): boolean =>
  node.kind === "leaf" ? !node.collapsed : subtreeHasLivePane(node);

/**
 * Scans a split's children from `from` in direction `step` and returns the index of
 * the first SIZE-FLEXIBLE child, or `-1`. Fixed rails are PASS-THROUGH, so a boundary
 * touching a rail can still reach the nearest flexible pane beyond it.
 *
 * @param split - The split whose children are scanned.
 * @param from - Index to start scanning from (inclusive).
 * @param step - Direction: `-1` toward the start, `+1` toward the end.
 * @returns The nearest flexible child index in that direction, or `-1`.
 */
export const nearestFlexibleIndex = (
  split: DockSplit,
  from: number,
  step: 1 | -1,
): number => {
  for (let i = from; i >= 0 && i < split.children.length; i += step)
    if (nodeHasLiveEdge(split.children[i])) return i;
  return -1;
};

/**
 * Reports whether the divider before child `index` is a RESIZABLE boundary: a
 * flexible pane must be reachable on EACH side, scanning outward past any run of
 * fixed rails. A boundary is inert only when one side has no flexible pane beyond its
 * rails (a rail at the outer edge, or a rail-flanked lone pane's outer seam).
 *
 * @param split - The split whose divider is classified.
 * @param index - Index of the child the divider precedes.
 * @returns `true` when a flexible pane is reachable on both sides.
 */
export const boundaryResizable = (split: DockSplit, index: number): boolean => {
  if (index <= 0 || index >= split.children.length) return false;
  return (
    nearestFlexibleIndex(split, index - 1, -1) !== -1 &&
    nearestFlexibleIndex(split, index, 1) !== -1
  );
};

/**
 * Scans a split's children from `from` in direction `step` and returns the index of
 * the first flexible child that still has ROOM TO SHRINK (fraction > `minFraction`).
 * Fixed rails and floor-locked panes are passed through.
 *
 * @param split - The split whose children are scanned.
 * @param from - Index to start scanning from (inclusive).
 * @param step - Direction: `-1` toward the start, `+1` toward the end.
 * @param minFraction - The floor below which a pane may not be shrunk: one number for
 *   every child, or a per-child list in child order (a pane declaring its own minimum
 *   stops being a shrink source sooner than its neighbours).
 * @param sizes - Sizes to judge by, when a cascade is part-way through and the stored
 *   fractions are no longer what is left. Omitted, the split's own are read.
 * @returns The nearest shrinkable child index in that direction, or `-1`.
 */
export const nearestShrinkableIndex = (
  split: DockSplit,
  from: number,
  step: 1 | -1,
  minFraction: number | readonly number[],
  sizes?: readonly number[],
): number => {
  for (let i = from; i >= 0 && i < split.children.length; i += step)
    if (
      nodeHasLiveEdge(split.children[i]) &&
      (sizes?.[i] ?? readChildSize(split.children[i], split.children.length)) >
        floorAt(minFraction, i)
    )
      return i;
  return -1;
};

/**
 * Computes a split's new size fractions for a divider drag of `deltaFraction` (signed:
 * positive moves the seam toward the split's END), transferring size so the grabbed
 * seam tracks the pointer 1:1 and the mechanism never dead-locks while any pane on the
 * shrink side has room. Grows the nearest flexible pane on the expanding side (past
 * fixed rails) and cascades the shrink across the other side, skipping rails and
 * floor-locked panes.
 *
 * @param split - The split whose divider is dragged.
 * @param boundaryIndex - The child index the divider precedes.
 * @param deltaFraction - Signed size-fraction the seam moves by (toward the end when
 *   positive).
 * @param minFraction - The floor below which no pane may be shrunk: one number for every
 *   child, or a per-child list in child order.
 * @returns A new full-length sizes array reflecting the (possibly cascaded) transfer.
 */
export const cascadeBoundaryResize = (
  split: DockSplit,
  boundaryIndex: number,
  deltaFraction: number,
  minFraction: number | readonly number[],
): number[] => {
  const next = split.children.map((child) =>
    readChildSize(child, split.children.length),
  );
  if (
    boundaryIndex <= 0 ||
    boundaryIndex >= split.children.length ||
    deltaFraction === 0
  )
    return next;
  const towardEnd = deltaFraction > 0;
  const growIndex = towardEnd
    ? nearestFlexibleIndex(split, boundaryIndex - 1, -1)
    : nearestFlexibleIndex(split, boundaryIndex, 1);
  if (growIndex < 0) return next;
  const shrinkStep: 1 | -1 = towardEnd ? 1 : -1;
  let scan = towardEnd ? boundaryIndex : boundaryIndex - 1;
  let remaining = Math.abs(deltaFraction);
  while (remaining > 1e-9) {
    // Judged against `next`, not the stored fractions: the cascade has already taken
    // room out of the panes it passed.
    const shrink = nearestShrinkableIndex(
      split,
      scan,
      shrinkStep,
      minFraction,
      next,
    );
    if (shrink < 0) break;
    const move = Math.min(
      remaining,
      next[shrink] - floorAt(minFraction, shrink),
    );
    next[growIndex] += move;
    next[shrink] -= move;
    remaining -= move;
    scan = shrink + shrinkStep;
  }
  return next;
};
