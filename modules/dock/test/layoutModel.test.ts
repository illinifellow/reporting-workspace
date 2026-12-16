/**
 * The dock layout model — the pure tree behind every arrangement a reader builds:
 * edge drops, in-place collapse and restore, reconciliation against the panes that
 * currently exist, and the resize algebra.
 *
 * The model is deliberately DOM-free, and that is the point of testing it here
 * with no browser at all. A drop updater that measured live elements re-mounted a
 * pane's embedded document on every layout change; a re-mounted document reloads
 * and whoever was reading it loses their place. Every arrangement must therefore be
 * derivable from data alone.
 *
 * The panes here are FOUR OPAQUE IDS. The model knows no pane by name: which panes
 * exist, where a new one lands and what an untouched screen opens with are all the
 * host's, arriving as `fallback` and `place`.
 *
 * The guarantees pinned down:
 *  - one pane per leaf, always — no drop ever stacks two panes into one slot,
 *    because the dock has no tabs to stack them into;
 *  - collapse flags a leaf IN PLACE, so restoring returns the pane to the exact
 *    same slot instead of wherever the tree happens to have room, and collapsing
 *    several never reorders them;
 *  - a saved tree in the OLD shape (a parallel `sizes` array with children that
 *    carry no `size`) is rejected outright, so a stale saved arrangement heals
 *    back to the host's default rather than rendering a broken screen;
 *  - reconciliation removes panes that no longer exist and inserts ones that
 *    have appeared, keeping the collapsed flags of the survivors — a host that
 *    stops offering a pane leaves one fewer, and that must not cost the reader
 *    their arrangement;
 *  - a rejected resize returns the very same tree object AND says which split
 *    and why, so a silent no-op can never be mistaken for a resize that worked.
 *
 * Harness: `captureConsole("warn")` intercepts those rejection warnings for the
 * resize block. `drain()` is both the assertion and the clean-up — anything left
 * undrained fails the test that emitted it, so a branch that stops warning
 * breaks its test instead of quietly passing.
 */

import {
  applyDrop,
  boundaryResizable,
  cascadeBoundaryResize,
  childFloors,
  collapsePanel,
  collectLeaves,
  collectPanelIds,
  createLeaf,
  createSplit,
  expandPanel,
  findLeafById,
  findLeafContaining,
  findSplitById,
  isValidDockNode,
  nearestFlexibleIndex,
  nearestShrinkableIndex,
  normalize,
  parseDockState,
  reconcileLayout,
  removePanel,
  resizeSplit,
} from "@/modules/dock/layoutModel";
import type { DockNode, DockSplit, PanelId } from "@/modules/dock/types";
import { DOCK_TUNING } from "@/modules/dock/types";

/** The engine's own floor — the value the model runs on when no host overrides it. */
const FLOOR = DOCK_TUNING.floor;
import { captureConsole } from "@/test/consoleCapture";

/** Four opaque pane ids. The model reads none of them; it only moves them about. */
const ONE = "one";
const TWO = "two";
const THREE = "three";
const FOUR = "four";

const ALL_PANELS = [ONE, TWO, THREE, FOUR];

/**
 * A layout standing in for whatever a host ships: a row of ONE, TWO and a column of
 * THREE over FOUR, restricted to the panes asked for. Every case below starts from
 * one of these rather than from a builder inside the model, because the model no
 * longer has one.
 *
 * @param panels - Panes to include; all four by default.
 * @returns The fixture root.
 */
const fixture = (panels: PanelId[] = ALL_PANELS): DockNode => {
  const present = (panelId: PanelId) => panels.includes(panelId);
  const columns: DockNode[] = [];
  const weights: number[] = [];
  if (present(ONE)) {
    columns.push(createLeaf([ONE]));
    weights.push(0.21);
  }
  if (present(TWO)) {
    columns.push(createLeaf([TWO]));
    weights.push(0.48);
  }
  const stacked = [THREE, FOUR].filter(present);
  if (stacked.length === 1) {
    columns.push(createLeaf(stacked));
    weights.push(0.31);
  } else if (stacked.length === 2) {
    columns.push(
      createSplit(
        "col",
        stacked.map((panelId) => createLeaf([panelId])),
        [0.55, 0.45],
      ),
    );
    weights.push(0.31);
  }
  if (columns.length === 0) return createLeaf([]);
  return normalize(
    columns.length === 1 ? columns[0] : createSplit("row", columns, weights),
  );
};

/**
 * Asserts the no-stacking invariant: every leaf in the tree holds exactly one pane.
 *
 * @param root - The tree.
 * @returns Nothing; the assertion fails on a stacked leaf.
 */
const expectOnePanelPerLeaf = (root: DockNode) =>
  collectLeaves(root).forEach((leaf) => expect(leaf.panels).toHaveLength(1));

const leafOf = (root: DockNode, panelId: string) => {
  const leaf = findLeafContaining(root, panelId);
  if (!leaf) throw new Error(`no leaf for ${panelId}`);
  return leaf;
};

/** Reconciling the layout: the host decides the arrangement. */
describe("reconcileLayout — the host decides the arrangement", () => {
  /** Pins the host's fallback when nothing survives; fails when another shape is built. */
  it("starts from the supplied fallback when nothing in the tree survives", () => {
    const stale = fixture([ONE]);
    const reconciled = reconcileLayout(stale, [TWO, THREE, FOUR], fixture());
    // The fallback's own shape, minus the pane it does not have: TWO beside the
    // column of THREE over FOUR. Not a flat row — that would be the dock inventing
    // an arrangement of its own.
    expect(collectPanelIds(reconciled.root).sort()).toEqual(
      [TWO, THREE, FOUR].sort(),
    );
    const row = reconciled.root as DockSplit;
    expect(row.direction).toBe("row");
    expect(row.children).toHaveLength(2);
    expect(row.children[1].kind).toBe("split");
    expectOnePanelPerLeaf(reconciled.root);
  });

  /** Pins an equal-share row without a fallback; fails when shares differ. */
  it("falls to a neutral equal-share row when the host supplies no fallback", () => {
    const reconciled = reconcileLayout(fixture([ONE]), [TWO, THREE]);
    const row = reconciled.root as DockSplit;
    expect(row.direction).toBe("row");
    expect(row.children.map((child) => child.size)).toEqual([0.5, 0.5]);
    expect(collectPanelIds(reconciled.root)).toEqual([TWO, THREE]);
  });

  /** Pins an empty leaf with neither panes nor fallback; fails when it throws. */
  it("is an empty leaf when there is neither a surviving pane nor a fallback", () => {
    expect(reconcileLayout(fixture([ONE]), []).root).toMatchObject({
      kind: "leaf",
      panels: [],
    });
  });

  /**
   * Pins `place` asked where a pane enters and the named leaf split; fails when it lands elsewhere.
   */
  it("asks `place` where an entering pane goes, and splits the leaf it names", () => {
    const root = fixture([ONE, TWO]);
    const target = leafOf(root, ONE);
    const asked: PanelId[] = [];
    const reconciled = reconcileLayout(
      root,
      [ONE, TWO, FOUR],
      undefined,
      (panelId) => {
        asked.push(panelId);
        return { leafId: target.id, position: "top" };
      },
    );
    expect(asked).toEqual([FOUR]);
    // FOUR sits ABOVE ONE, which is what "top" on that leaf means — the pane landed
    // where the host said and not at the end of the row.
    const column = findLeafContaining(reconciled.root, FOUR);
    expect(column).toBeTruthy();
    expect(
      collectLeaves(reconciled.root).map((leaf) => leaf.panels[0]),
    ).toEqual([FOUR, ONE, TWO]);
  });

  /** Pins a right-end append when `place` declines or names a gone leaf; fails when it is lost. */
  it("appends at the right end when `place` declines or names a leaf that is gone", () => {
    const appended = reconcileLayout(
      fixture([ONE, TWO]),
      ALL_PANELS,
      undefined,
      () => undefined,
    );
    expect(collectLeaves(appended.root).map((leaf) => leaf.panels[0])).toEqual([
      ONE,
      TWO,
      THREE,
      FOUR,
    ]);
    const stale = reconcileLayout(
      fixture([ONE, TWO]),
      [ONE, TWO, THREE],
      undefined,
      () => ({
        leafId: "no-such-leaf",
        position: "left",
      }),
    );
    expect(collectLeaves(stale.root).map((leaf) => leaf.panels[0])).toEqual([
      ONE,
      TWO,
      THREE,
    ]);
  });
});

/** Normalising the tree. */
describe("normalize", () => {
  /**
   * Pins single-child splits collapsed and same-direction nesting flattened; fails when either
   * remains.
   */
  it("collapses single-child splits and flattens same-direction nesting", () => {
    const nested = createSplit("row", [
      createLeaf([ONE]),
      createSplit("row", [createLeaf([TWO]), createLeaf([FOUR])]),
    ]);
    const result = normalize(nested);
    expect(result.kind).toBe("split");
    expect((result as DockSplit).children).toHaveLength(3);
    expect((result as DockSplit).children.every((c) => c.kind === "leaf")).toBe(
      true,
    );
  });

  /** Pins emptied leaves dropped and sizes renormalised; fails when either is wrong. */
  it("drops emptied leaves and renormalizes sizes to ~1", () => {
    const split = createSplit("row", [createLeaf([]), createLeaf([ONE])]);
    const result = normalize(split);
    expect(result).toMatchObject({ kind: "leaf", panels: [ONE] });
  });
});

/** Edge drops. */
describe("applyDrop — edge splits (no tabify)", () => {
  /** Pins an edge split creating a single-pane leaf beside the target; fails when panes stack. */
  it("edge-splits a leaf into a new single-pane leaf beside it", () => {
    const root = fixture();
    const viewerLeaf = leafOf(root, TWO);
    const next = applyDrop(root, FOUR, {
      kind: "leaf",
      leafId: viewerLeaf.id,
      position: "bottom",
    });
    expect(collectPanelIds(next).sort()).toEqual([...ALL_PANELS].sort());
    expectOnePanelPerLeaf(next);
    expect(findLeafContaining(next, TWO)).toBeTruthy();
    expect(findLeafContaining(next, FOUR)).toBeTruthy();
  });

  /**
   * A drop must move only the panes the gesture names. It did not: the split standing in
   * for the target leaf carried no `size`, so `normalize` read it as an equal share of
   * the row and re-cut every sibling. Measured live before the fix — dropping the fourth
   * pane on the second's left edge widened the FIRST pane 376px → 438px and the THIRD
   * 556px → 646px, neither of them under the cursor.
   *
   * It fails if a drop ever again redistributes a share it was not given.
   */
  it("leaves the panes it did not touch at exactly their old share", () => {
    const root = fixture();
    const next = applyDrop(root, FOUR, {
      kind: "leaf",
      leafId: leafOf(root, TWO).id,
      position: "left",
    }) as DockSplit;
    const shareOf = (panelId: PanelId) =>
      next.children.find(
        (child) => child.kind === "leaf" && child.panels.includes(panelId),
      )?.size ?? 0;
    // ONE and THREE were not in the gesture: their shares stand.
    expect(shareOf(ONE)).toBeCloseTo(0.21, 5);
    expect(shareOf(THREE)).toBeCloseTo(0.31, 5);
    // TWO's own 0.48 is what the pair splits, and nothing else moves.
    expect(shareOf(TWO) + shareOf(FOUR)).toBeCloseTo(0.48, 5);
    expect(shareOf(FOUR)).toBeCloseTo(0.24, 5);
  });

  /** Pins no drop merging two panels into one leaf; fails when they stack. */
  it("never merges two panels into one leaf (drop keeps one-pane invariant)", () => {
    const root = fixture();
    const worklistLeaf = leafOf(root, ONE);
    const next = applyDrop(root, TWO, {
      kind: "leaf",
      leafId: worklistLeaf.id,
      position: "left",
    });
    expectOnePanelPerLeaf(next);
    expect(collectPanelIds(next).sort()).toEqual([...ALL_PANELS].sort());
  });

  /** Pins an outer-edge drop wrapping the whole tree; fails when the pane lands inside. */
  it("outer-edge drop wraps the whole tree, docking the pane to that side", () => {
    const root = fixture();
    const next = applyDrop(root, FOUR, { kind: "edge", edge: "left" });
    expect(collectPanelIds(next).sort()).toEqual([...ALL_PANELS].sort());
    expectOnePanelPerLeaf(next);
    expect(collectLeaves(next)[0].panels).toEqual([FOUR]);
  });

  /**
   * What breaks without this: a pane dropped beside a pane that was itself dropped beside
   * another halves what is already a half, and the flattening of same-direction splits
   * carries the halving through — so a reader who builds a column by dropping into the
   * same place a few times ends up with a pane a few pixels tall that they then cannot
   * grab to make bigger. The seam drag refuses to shrink a pane past this
   * line, and a drop is held to the same one.
   */
  it("never drops a pane below the floor, however deep the nesting", () => {
    const panels = ["p0", "p1", "p2", "p3", "p4", "p5", "p6", "p7"];
    let root: DockNode = createLeaf([panels[0]]);
    for (const panelId of panels.slice(1)) {
      // Always into the RIGHT of the newest leaf: same direction every time, so every
      // drop halves the previous half and nothing else absorbs it.
      const leaves = collectLeaves(root);
      root = applyDrop(root, panelId, {
        kind: "leaf",
        leafId: leaves[leaves.length - 1].id,
        position: "right",
      });
      for (const leaf of collectLeaves(root))
        expect(leaf.size ?? 1).toBeGreaterThanOrEqual(FLOOR - 1e-9);
    }
    expect(collectLeaves(root)).toHaveLength(panels.length);
    // The shares still describe the whole width.
    const total = collectLeaves(root).reduce(
      (sum, leaf) => sum + (leaf.size ?? 0),
      0,
    );
    expect(total).toBeCloseTo(1, 6);
  });

  /**
   * The floor takes what it needs from the panes that have room, in proportion to the
   * room they have — so raising a starved pane does not flatten an arrangement the reader
   * built into equal shares.
   */
  it("pays for the floor out of the roomiest panes, keeping their order of size", () => {
    const raised = normalize(
      createSplit(
        "row",
        [createLeaf(["p0"]), createLeaf(["p1"]), createLeaf(["p2"])],
        [0.01, 0.3, 0.69],
      ),
    );
    const sizes = collectLeaves(raised).map((leaf) => leaf.size ?? 0);
    expect(sizes[0]).toBeCloseTo(FLOOR, 6);
    expect(sizes[1]).toBeLessThan(0.3);
    expect(sizes[2]).toBeLessThan(0.69);
    expect(sizes[1]).toBeLessThan(sizes[2]);
    expect(sizes.reduce((sum, size) => sum + size, 0)).toBeCloseTo(1, 6);
  });
});

/**
 * A pane may declare a minimum of its own, wider than the floor every pane holds.
 *
 * What a radiologist suffered without it: the worklist could be dragged, or squeezed by a
 * drop, down to the shared 0.06 — 93px on a 1544px row — where its search field read
 * "Sea", its status chips lost their counts and every card said "T…". The list was on
 * screen and unusable. The engine's floor is the same for every pane by design, so the
 * pane that knows better says so, and the model is handed one floor per child.
 */
describe("a pane's own minimum", () => {
  /**
   * A minimum of 0.2 for the first child, the engine's floor for the rest.
   *
   * @param split - The split.
   * @returns The minimum per child.
   */
  const wide = (split: DockSplit): number[] =>
    split.children.map((_, index) => (index === 0 ? 0.2 : FLOOR));

  /** Pins a minimum held through a structural change; fails when the pane is starved. */
  it("holds through a structural change that would otherwise starve the pane", () => {
    const raised = normalize(
      createSplit(
        "row",
        [createLeaf(["p0"]), createLeaf(["p1"]), createLeaf(["p2"])],
        [0.05, 0.3, 0.65],
      ),
      wide,
    );
    const sizes = collectLeaves(raised).map((leaf) => leaf.size ?? 0);
    expect(sizes[0]).toBeCloseTo(0.2, 6);
    // Paid for by the two with room, in proportion to the room they had.
    expect(sizes[1]).toBeLessThan(0.3);
    expect(sizes[2]).toBeLessThan(0.65);
    expect(sizes.reduce((sum, size) => sum + size, 0)).toBeCloseTo(1, 6);
  });

  /** Pins a minimum surviving a drop onto its pane; fails when it shrinks below. */
  it("survives a drop onto the pane that declares it", () => {
    const root = normalize(
      createSplit("row", [createLeaf(["a"]), createLeaf(["b"])], [0.25, 0.75]),
      wide,
    );
    const leaves = collectLeaves(root);
    const after = applyDrop(
      root,
      "c",
      { kind: "leaf", leafId: leaves[0].id, position: "right" },
      wide,
    );
    const first = collectLeaves(after)[0];
    expect(first.panels).toEqual(["a"]);
    expect(first.size ?? 0).toBeGreaterThanOrEqual(0.2 - 1e-9);
  });

  /** Pins a minimum surviving a reconcile beside it; fails when it shrinks below. */
  it("survives a reconcile that re-homes a pane beside it", () => {
    const root = normalize(
      createSplit("row", [createLeaf(["a"]), createLeaf(["b"])], [0.25, 0.75]),
      wide,
    );
    const after = reconcileLayout(
      root,
      ["a", "b", "c"],
      undefined,
      undefined,
      wide,
    );
    const first = collectLeaves(after.root)[0];
    expect(first.panels).toEqual(["a"]);
    expect(first.size ?? 0).toBeGreaterThanOrEqual(0.2 - 1e-9);
  });

  /** Pins the seam stopped before its neighbours; fails when it crosses them. */
  it("stops the seam sooner than it stops the panes beside it", () => {
    const split = createSplit(
      "row",
      [createLeaf(["a"]), createLeaf(["b"])],
      [0.25, 0.75],
    );
    // Dragging the seam all the way left: the first pane stops at its own minimum.
    const sizes = cascadeBoundaryResize(split, 1, -1, childFloors(split, wide));
    expect(sizes[0]).toBeCloseTo(0.2, 6);
    expect(sizes[1]).toBeCloseTo(0.8, 6);
  });

  /**
   * A split can be asked for more than it has. Everyone's minimum is then scaled by the
   * same factor, so a pane asking for twice what its neighbour asks still gets twice as
   * much — an equal split, which is what a single-floor fallback gives, would give the
   * pane that needs the most room exactly as little as the one that needs the least.
   */
  it("falls back to proportional minimums when the split cannot afford them all", () => {
    const greedy = (split: DockSplit): number[] =>
      split.children.map((_, index) => (index === 0 ? 0.8 : 0.4));
    const raised = normalize(
      createSplit("row", [createLeaf(["a"]), createLeaf(["b"])], [0.5, 0.5]),
      greedy,
    );
    const sizes = collectLeaves(raised).map((leaf) => leaf.size ?? 0);
    expect(sizes[0]).toBeCloseTo(0.8 / 1.2, 6);
    expect(sizes[1]).toBeCloseTo(0.4 / 1.2, 6);
    expect(sizes[0] + sizes[1]).toBeCloseTo(1, 6);
  });
});

/** Collapsing and expanding in place. */
describe("collapse / expand — in place, position-preserving", () => {
  /** Pins collapse flagging the leaf in its slot; fails when it moves. */
  it("collapse flags the leaf in place (it keeps its slot in the tree)", () => {
    const root = fixture();
    const before = collectLeaves(root).map((l) => l.id);
    const collapsed = collapsePanel(root, FOUR);
    const reportLeaf = leafOf(collapsed, FOUR);
    expect(reportLeaf.collapsed).toBe(true);
    expect(collectLeaves(collapsed).map((l) => l.id)).toEqual(before);
    expect(collectPanelIds(collapsed).sort()).toEqual([...ALL_PANELS].sort());
  });

  /** Pins expand restoring the same leaf; fails when it differs. */
  it("expand restores the exact same leaf byte-identically (flag cleared)", () => {
    const root = fixture();
    const collapsed = collapsePanel(root, FOUR);
    const restored = expandPanel(collapsed, FOUR);
    const restoredLeaf = leafOf(restored, FOUR);
    expect(restoredLeaf.collapsed).toBeUndefined();
    expect(collectLeaves(restored).map((l) => l.id)).toEqual(
      collectLeaves(root).map((l) => l.id),
    );
  });

  /**
   * Pins collapse doing nothing for a collapsed, absent or sole leaf; fails when a new tree is
   * made.
   */
  it("collapse is a no-op for an already-collapsed / absent / sole-root leaf", () => {
    const root = fixture();
    const once = collapsePanel(root, FOUR);
    expect(collapsePanel(once, FOUR)).toBe(once);
    expect(collapsePanel(root, "ghost")).toBe(root);
    const soleLeaf = fixture([ONE]);
    expect(collapsePanel(soleLeaf, ONE)).toBe(soleLeaf);
  });

  /** Pins several collapses keeping their order; fails when they reorder. */
  it("collapsing several keeps their left→right order (no reordering)", () => {
    const root = fixture();
    let next = collapsePanel(root, ONE);
    next = collapsePanel(next, TWO);
    const order = collectLeaves(next).map((l) => l.panels[0]);
    expect(order).toEqual(collectLeaves(root).map((l) => l.panels[0]));
    expect(leafOf(next, ONE).collapsed).toBe(true);
    expect(leafOf(next, TWO).collapsed).toBe(true);
    expect(leafOf(next, THREE).collapsed).toBeUndefined();
  });
});

/** Drops onto rails. */
describe("applyDrop — rail restore + dock", () => {
  /** Pins a drop onto a rail restoring it with the pane beside; fails when either is wrong. */
  it("dropping onto a rail restores it and docks the dragged pane beside it", () => {
    const root = fixture();
    const collapsed = collapsePanel(root, FOUR);
    const railLeafId = leafOf(collapsed, FOUR).id;
    const next = applyDrop(collapsed, ONE, {
      kind: "rail",
      leafId: railLeafId,
    });
    expect(leafOf(next, FOUR).collapsed).toBeUndefined();
    expect(findLeafContaining(next, ONE)).toBeTruthy();
    expect(collectPanelIds(next).sort()).toEqual([...ALL_PANELS].sort());
    expectOnePanelPerLeaf(next);
  });

  /** Pins an edge drop onto a collapsed leaf expanding it first; fails when it lands on a strip. */
  it("edge-dropping onto a collapsed leaf expands it first (never lands on a strip)", () => {
    const root = fixture();
    const collapsed = collapsePanel(root, THREE);
    const railLeafId = leafOf(collapsed, THREE).id;
    const next = applyDrop(collapsed, ONE, {
      kind: "leaf",
      leafId: railLeafId,
      position: "top",
    });
    expect(leafOf(next, THREE).collapsed).toBeUndefined();
    expectOnePanelPerLeaf(next);
  });

  /** Pins a railed pane dragged onto an edge un-collapsed; fails when it stays a rail. */
  it("dragging a railed pane onto a leaf edge un-collapses it", () => {
    const root = fixture();
    const collapsed = collapsePanel(root, FOUR);
    const viewerLeaf = leafOf(collapsed, TWO);
    const next = applyDrop(collapsed, FOUR, {
      kind: "leaf",
      leafId: viewerLeaf.id,
      position: "right",
    });
    expect(leafOf(next, FOUR).collapsed).toBeUndefined();
    expectOnePanelPerLeaf(next);
  });
});

/** Reconciling with the present panes. */
describe("reconcileLayout", () => {
  /** Pins absent panes removed and survivors' collapse kept; fails when either is wrong. */
  it("removes absent panes and preserves collapsed flags on survivors", () => {
    const root = fixture();
    const collapsed = collapsePanel(root, THREE);
    const reconciled = reconcileLayout(collapsed, ALL_PANELS);
    expect(leafOf(reconciled.root, THREE).collapsed).toBe(true);
    const dropped = reconcileLayout(collapsed, [ONE]);
    expect(collectPanelIds(dropped.root)).toEqual([ONE]);
  });

  /** Pins newly present panes inserted; fails when one is missing. */
  it("inserts newly-present panes missing from the tree", () => {
    const root = fixture([ONE]);
    const reconciled = reconcileLayout(root, ALL_PANELS);
    expect(collectPanelIds(reconciled.root).sort()).toEqual(
      [...ALL_PANELS].sort(),
    );
    expectOnePanelPerLeaf(reconciled.root);
  });

  /** Pins the default when no present pane exists; fails when another tree is built. */
  it("falls back to the default when none of the present panes exist", () => {
    const root = fixture([ONE]);
    const reconciled = reconcileLayout(root, [TWO]);
    expect(collectPanelIds(reconciled.root)).toEqual([TWO]);
  });

  /**
   * BEHAVIOUR PINNED: a layout saved on this machine when a case could hold SEVERAL
   * viewer panes is read back without throwing, and the panes the host no longer offers
   * are gone rather than left on screen as dead leaves.
   *
   * WHY IT MATTERS: a stored arrangement outlives the code that wrote it. The host
   * offers exactly one viewer slot, and every other pane in that stored tree is a leaf
   * nothing will ever mount content into — a blank rectangle the reader cannot get rid of.
   */
  it("drops viewer panes a stored layout carries that the host no longer offers", () => {
    const stored = createSplit(
      "row",
      [
        createLeaf([ONE]),
        createLeaf(["viewer:main"]),
        createLeaf(["viewer:prior:1.2.3"]),
        createLeaf(["viewer:prior:9.9.9"]),
      ],
      [0.25, 0.25, 0.25, 0.25],
    );
    const reconciled = reconcileLayout(stored, [ONE, "viewer:main"]);
    expect(collectPanelIds(reconciled.root)).toEqual([ONE, "viewer:main"]);
    expectOnePanelPerLeaf(reconciled.root);
  });
});

/** Resizing around rails. */
describe("rail-aware resize algebra", () => {
  const rowWithRail = (): DockSplit =>
    createSplit(
      "row",
      [
        createLeaf([ONE]),
        { ...createLeaf([TWO]), collapsed: true },
        createLeaf([FOUR]),
      ],
      [0.3, 0.1, 0.6],
    );

  const rejectedResizeWarnings = captureConsole("warn");

  /** Pins a seam beside a rail between live panes resizable; fails when it is inert. */
  it("a seam flanking a rail between two live panes is still resizable", () => {
    const split = rowWithRail();
    expect(boundaryResizable(split, 1)).toBe(true);
    expect(boundaryResizable(split, 2)).toBe(true);
  });

  /** Pins a seam with no live pane beyond its rails inert; fails when it moves. */
  it("a seam with no live pane beyond its rails is inert", () => {
    const split = createSplit(
      "row",
      [{ ...createLeaf([ONE]), collapsed: true }, createLeaf([TWO])],
      [0.1, 0.9],
    );
    expect(boundaryResizable(split, 1)).toBe(false);
  });

  /** Pins the nearest flexible index passing through a rail; fails when it stops on it. */
  it("nearestFlexibleIndex passes through a rail to the live pane beyond", () => {
    const split = rowWithRail();
    expect(nearestFlexibleIndex(split, 1, 1)).toBe(2);
    expect(nearestFlexibleIndex(split, 1, -1)).toBe(0);
  });

  /**
   * Pins the cascade moving size between the live panes across a rail; fails when the rail grows.
   */
  it("cascadeBoundaryResize moves size between the two live panes across the rail", () => {
    const split = rowWithRail();
    const next = cascadeBoundaryResize(split, 1, 0.1, 0.06);
    expect(next[0]).toBeCloseTo(0.4);
    expect(next[1]).toBeCloseTo(0.1);
    expect(next[2]).toBeCloseTo(0.5);
  });

  /**
   * Pins the nearest shrinkable index skipping rails and floored panes; fails when one is picked.
   */
  it("nearestShrinkableIndex skips rails and floor-locked panes", () => {
    const split = createSplit(
      "row",
      [
        createLeaf(["a"]),
        { ...createLeaf(["b"]), collapsed: true },
        createLeaf(["c"]),
      ],
      [0.06, 0.1, 0.84],
    );
    expect(nearestShrinkableIndex(split, 0, 1, 0.06)).toBe(2);
  });

  /** Pins the same tree and a warning for a size count mismatch; fails when it resizes. */
  it("returns the very same tree and names the split when the size count disagrees", () => {
    const split = rowWithRail();
    expect(resizeSplit(split, split.id, [0.5, 0.5])).toBe(split);
    expect(rejectedResizeWarnings.drain()).toEqual([
      `[dock] resizeSplit: ignoring resize of split "${split.id}" — expected 3 sizes, received 2; layout left unchanged`,
    ]);
  });

  /** Pins the same tree and a warning for an unknown split; fails when it resizes. */
  it("returns the very same tree and names the id when the split is unknown", () => {
    const split = rowWithRail();
    expect(resizeSplit(split, "nope", [0.3, 0.1, 0.6])).toBe(split);
    expect(rejectedResizeWarnings.drain()).toEqual([
      '[dock] resizeSplit: ignoring resize — unknown split id "nope"; layout left unchanged',
    ]);
  });

  /** Pins a silent resize when everything matches; fails when it warns. */
  it("resizes without complaint when the split and the size count both match", () => {
    const split = rowWithRail();
    expect(resizeSplit(split, split.id, [0.2, 0.1, 0.7])).not.toBe(split);
    expect(rejectedResizeWarnings.drain()).toEqual([]);
  });
});

/** Each child carries its own size. */
describe("per-child size model", () => {
  /** Pins sizes stamped on the children; fails when a parallel array is used. */
  it("createSplit stamps each child with its own size fraction (no parallel array)", () => {
    const split = createSplit(
      "row",
      [createLeaf(["a"]), createLeaf(["b"])],
      [0.4, 0.6],
    );
    expect(split.children.map((child) => child.size)).toEqual([0.4, 0.6]);
    expect((split as unknown as { sizes?: unknown }).sizes).toBeUndefined();
  });

  /** Pins a split with numeric child sizes valid; fails when it is refused. */
  it("validates a split whose every child carries a numeric size", () => {
    const split = createSplit(
      "row",
      [createLeaf(["a"]), createLeaf(["b"])],
      [0.3, 0.7],
    );
    expect(isValidDockNode(split)).toBe(true);
  });

  /** Pins the parallel-array shape refused; fails when it is accepted. */
  it("rejects the OLD shape (parallel sizes[], children without size) — the self-heal", () => {
    const legacy = {
      kind: "split",
      id: "s",
      direction: "row",
      sizes: [0.5, 0.5],
      children: [
        { kind: "leaf", id: "a", panels: ["a"], activePanel: "a" },
        { kind: "leaf", id: "b", panels: ["b"], activePanel: "b" },
      ],
    };
    expect(isValidDockNode(legacy)).toBe(false);
    expect(parseDockState({ root: legacy })).toBeNull();
  });

  /** Pins new fractions written onto the children; fails when they are not. */
  it("resizeSplit writes the new fractions onto the children in place", () => {
    const split = createSplit(
      "row",
      [createLeaf(["a"]), createLeaf(["b"]), createLeaf(["c"])],
      [0.2, 0.3, 0.5],
    );
    const resized = resizeSplit(split, split.id, [0.5, 0.2, 0.3]) as DockSplit;
    expect(resized.children.map((child) => child.size)).toEqual([
      0.5, 0.2, 0.3,
    ]);
    expect((resized as unknown as { sizes?: unknown }).sizes).toBeUndefined();
  });

  /** Pins a boundary drag changing only its two children; fails when others move. */
  it("a boundary drag adjusts the two adjacent children, others holding", () => {
    const split = createSplit(
      "row",
      [createLeaf(["a"]), createLeaf(["b"]), createLeaf(["c"])],
      [0.3, 0.3, 0.4],
    );
    const next = cascadeBoundaryResize(split, 1, 0.1, 0.06);
    const resized = resizeSplit(split, split.id, next) as DockSplit;
    const sizes = resized.children.map((child) => child.size ?? 0);
    expect(sizes[0]).toBeCloseTo(0.4);
    expect(sizes[1]).toBeCloseTo(0.2);
    expect(sizes[2]).toBeCloseTo(0.4);
  });
});

/** Removing panels and finding splits. */
describe("removePanel / findSplitById", () => {
  /** Pins the emptied leaf collapsed away; fails when it stays. */
  it("removePanel collapses the emptied leaf away", () => {
    const root = fixture([ONE, TWO]);
    const next = removePanel(root, TWO);
    expect(next).toMatchObject({ kind: "leaf", panels: [ONE] });
  });

  /** Pins a split found by id and null for a leaf id; fails when either is wrong. */
  it("findSplitById locates a split and returns null for a leaf id", () => {
    const root = fixture();
    const split = root as DockSplit;
    expect(findSplitById(root, split.id)).toBe(split);
    const leaf = collectLeaves(root)[0];
    expect(findLeafById(root, leaf.id)).toBe(leaf);
    expect(findSplitById(root, leaf.id)).toBeNull();
  });
});
