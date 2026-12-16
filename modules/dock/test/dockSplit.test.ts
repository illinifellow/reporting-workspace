/**
 * The split-rendering algebra: which panes are live, which are minified rails,
 * which may absorb leftover space, and how a column's children group into the
 * runs and rails it is drawn from.
 *
 * The load-bearing property is that all of it is PURE over the layout model and
 * never reads the DOM. A dock that measured live elements while re-planning
 * re-mounted a pane's embedded document on every change, and a re-mounted document
 * reloads — whoever was reading it loses their place and their scroll position.
 * So the plan must be computable without a browser, and this file
 * computes it without one.
 *
 * What would have to break for these to fail: a rail counted as live (a
 * minified pane claiming width it should not have), a nested split mistaken for
 * a rail, a fillable check that lets a non-filling pane stretch, or a segment plan
 * that skips or repeats a child index — the latter drawing a pane twice or not
 * at all.
 */

import {
  buildColumnSegments,
  hasFillablePane,
  hasLivePane,
  seamPxPerFraction,
  subtreeHasContent,
} from "@/modules/dock/dockSplit";
import { createLeaf, createSplit } from "@/modules/dock/layoutModel";
import type { DockLeaf, DockNode } from "@/modules/dock/types";

/**
 * Four opaque pane ids. The dock knows no pane by name, so the fixtures name none:
 * `ONE` stands where a non-filling pane is wanted, the rest are interchangeable.
 */
const ONE = "one";
const TWO = "two";
const THREE = "three";
const FOUR = "four";

/**
 * A collapsed leaf holding one panel — the in-place minified (rail) state.
 *
 * @param panelId - The panel.
 * @returns The collapsed leaf.
 */
const railLeaf = (panelId: string): DockLeaf => ({
  ...createLeaf([panelId]),
  collapsed: true,
});

/**
 * The ordered list of model indices a segment plan spans, rails contributing
 * their single index. Compared against the children's own indices it proves
 * completeness, ordering and non-duplication in one assertion.
 *
 * @param segments - The segment plan.
 * @returns The model indices in order.
 */
const coveredIndices = (
  segments: ReturnType<typeof buildColumnSegments>,
): number[] =>
  segments.flatMap((segment) =>
    segment.kind === "rail"
      ? [segment.index]
      : segment.members.map((member) => member.index),
  );

/** Whether a subtree carries content. */
describe("subtreeHasContent", () => {
  /** Pins true when some leaf has content; fails when it is missed. */
  it("is true only when some leaf in the subtree carries content", () => {
    const live = createLeaf([TWO]);
    const other = createLeaf([FOUR]);
    const split = createSplit("row", [live, other]);
    expect(subtreeHasContent(split, new Set([other.id]))).toBe(true);
    expect(subtreeHasContent(live, new Set([live.id]))).toBe(true);
    expect(subtreeHasContent(live, new Set([other.id]))).toBe(false);
  });

  /** Pins false for an empty subtree; fails when it reads true. */
  it("is false for an all-empty subtree", () => {
    const split = createSplit("row", [createLeaf([TWO]), createLeaf([FOUR])]);
    expect(subtreeHasContent(split, new Set<string>())).toBe(false);
  });
});

/** Whether a subtree has a live pane. */
describe("hasLivePane", () => {
  /** Pins a leaf's own collapsed flag followed; fails when it is ignored. */
  it("tracks a leaf's own collapsed flag", () => {
    expect(hasLivePane(createLeaf([TWO]))).toBe(true);
    expect(hasLivePane(railLeaf(TWO))).toBe(false);
  });

  /**
   * Pins true with any expanded descendant, false when all are rails; fails when either is wrong.
   */
  it("is true when any descendant leaf is expanded, false when all are rails", () => {
    const mixed = createSplit("col", [railLeaf(THREE), createLeaf([FOUR])]);
    expect(hasLivePane(mixed)).toBe(true);
    const allRails = createSplit("col", [railLeaf(THREE), railLeaf(FOUR)]);
    expect(hasLivePane(allRails)).toBe(false);
  });
});

/** Whether a subtree has a pane that may fill. */
describe("hasFillablePane", () => {
  const nonFillable = new Set([ONE]);

  /** Pins true for a live leaf with a fillable panel; fails when it reads false. */
  it("is true for a live leaf that holds at least one fillable panel", () => {
    expect(hasFillablePane(createLeaf([TWO]), nonFillable)).toBe(true);
  });

  /** Pins false for a live leaf whose only panel opts out; fails when it reads true. */
  it("is false for a live leaf whose only panel opts out of filling", () => {
    expect(hasFillablePane(createLeaf([ONE]), nonFillable)).toBe(false);
  });

  /** Pins false for a collapsed leaf; fails when it reads true. */
  it("is false for a collapsed leaf even when its panel would fill", () => {
    expect(hasFillablePane(railLeaf(TWO), nonFillable)).toBe(false);
  });

  /** Pins the recursion over live descendants; fails when a subtree is misjudged. */
  it("recurses: a subtree fills only when some live descendant may fill", () => {
    const fillableBeside = createSplit("row", [
      createLeaf([ONE]),
      createLeaf([TWO]),
    ]);
    expect(hasFillablePane(fillableBeside, nonFillable)).toBe(true);
    const fillableWithRail = createSplit("row", [
      createLeaf([ONE]),
      railLeaf(TWO),
    ]);
    expect(hasFillablePane(fillableWithRail, nonFillable)).toBe(false);
  });
});

/** Building a column's segments. */
describe("buildColumnSegments", () => {
  /**
   * Pins live runs grouped and rails isolated, every index once in order; fails when one is missed
   * or repeated.
   */
  it("groups consecutive live members into one run and isolates rails, spanning every index once in order", () => {
    const split = createSplit(
      "col",
      [
        createLeaf([TWO]),
        railLeaf(ONE),
        createLeaf([THREE]),
        createLeaf([FOUR]),
        railLeaf("extra"),
      ],
      [0.2, 0.1, 0.3, 0.3, 0.1],
    );
    const segments = buildColumnSegments(split);
    expect(segments.map((segment) => segment.kind)).toEqual([
      "live",
      "rail",
      "live",
      "rail",
    ]);
    const secondLive = segments[2];
    if (secondLive.kind !== "live") throw new Error("expected a live segment");
    expect(secondLive.startIndex).toBe(2);
    expect(secondLive.members.map((member) => member.index)).toEqual([2, 3]);
    expect(coveredIndices(segments)).toEqual([0, 1, 2, 3, 4]);
  });

  /** Pins fractions rebuilt from segments summing to one; fails when they drift. */
  it("fractions reconstructed from the segments sum to the whole (~1)", () => {
    const split = createSplit(
      "col",
      [
        createLeaf([TWO]),
        railLeaf(ONE),
        createLeaf([THREE]),
        createLeaf([FOUR]),
      ],
      [0.25, 0.1, 0.3, 0.35],
    );
    const segments = buildColumnSegments(split);
    const total = segments.reduce((sum, segment) => {
      if (segment.kind === "rail")
        return sum + (split.children[segment.index].size ?? 0);
      return (
        sum +
        segment.members.reduce(
          (runSum, member) => runSum + (split.children[member.index].size ?? 0),
          0,
        )
      );
    }, 0);
    expect(total).toBeCloseTo(1);
  });

  /** Pins one rail segment per child for an all-rail column; fails when a run appears. */
  it("all-collapsed column yields one rail segment per child (no live run)", () => {
    const split = createSplit("col", [
      railLeaf(THREE),
      railLeaf(FOUR),
      railLeaf(ONE),
    ]);
    const segments = buildColumnSegments(split);
    expect(segments.map((segment) => segment.kind)).toEqual([
      "rail",
      "rail",
      "rail",
    ]);
    expect(coveredIndices(segments)).toEqual([0, 1, 2]);
  });

  /** Pins one run for an all-live column; fails when it splits. */
  it("all-live column collapses to a single run spanning every child from index 0", () => {
    const split = createSplit("col", [
      createLeaf([TWO]),
      createLeaf([THREE]),
      createLeaf([FOUR]),
    ]);
    const segments = buildColumnSegments(split);
    expect(segments).toHaveLength(1);
    const only = segments[0];
    if (only.kind !== "live") throw new Error("expected a live segment");
    expect(only.startIndex).toBe(0);
    expect(only.members.map((member) => member.index)).toEqual([0, 1, 2]);
  });

  /** Pins a single-child column of either kind; fails when either breaks. */
  it("handles a single-child column of either kind", () => {
    const liveOnly = buildColumnSegments(
      createSplit("col", [createLeaf([FOUR])]),
    );
    expect(liveOnly).toHaveLength(1);
    expect(liveOnly[0].kind).toBe("live");
    const railOnly = buildColumnSegments(createSplit("col", [railLeaf(FOUR)]));
    expect(railOnly).toHaveLength(1);
    expect(railOnly[0].kind).toBe("rail");
  });

  /** Pins a nested split taken as live; fails when it becomes a rail. */
  it("a nested split child is treated as a live member, never a rail", () => {
    const innerAllRail = createSplit("row", [railLeaf(THREE), railLeaf(FOUR)]);
    const outer = createSplit("col", [railLeaf(ONE), innerAllRail]);
    const segments = buildColumnSegments(outer);
    expect(segments.map((segment) => segment.kind)).toEqual(["rail", "live"]);
    const live = segments[1];
    if (live.kind !== "live") throw new Error("expected a live segment");
    expect(
      live.members.map((member) => (member.child as DockNode).kind),
    ).toEqual(["split"]);
  });
});

/**
 * A seam follows the pointer one to one. Guards the drag that crawled at 57% of the pointer on dev
 * when the viewer was folded to a rail: numbers are the ones measured on the live dock.
 */
describe("seamPxPerFraction", () => {
  /**
   * Pins a seam beside a non-growing pane moved by that pane's pixels per share; fails when the
   * ratio differs.
   */
  it("moves a seam beside a pane that never grows by that pane's own pixels per share", () => {
    // worklist (never grows) | viewer rail | column taking all the free width
    const ratio = seamPxPerFraction({
      fractions: [0.221, 0.447, 0.332],
      lengths: [365, 22, 1237],
      growable: [false, false, true],
      growIndex: 0,
      shrinkIndex: 2,
    });
    expect(ratio).toBeCloseTo(365 / 0.221, 3);
    expect((200 / ratio) * (365 / 0.221)).toBeCloseTo(200, 3);
  });

  /** Pins the same ratio when every pane shrinks in proportion; fails when it differs. */
  it("uses the same measure when the bases overflow and every pane shrinks in proportion", () => {
    const ratio = seamPxPerFraction({
      fractions: [0.221, 0.447, 0.332],
      lengths: [358.9, 725.9, 539.2],
      growable: [false, true, true],
      growIndex: 1,
      shrinkIndex: 0,
    });
    expect(ratio).toBeCloseTo(358.9 / 0.221, 3);
  });

  /** Pins the pair's pixels over its share when both grow; fails when it differs. */
  it("uses the pair's pixels over the pair's share when both panes grow", () => {
    expect(
      seamPxPerFraction({
        fractions: [0.221, 0.447, 0.332],
        lengths: [358.9, 725.9, 539.2],
        growable: [false, true, true],
        growIndex: 1,
        shrinkIndex: 2,
      }),
    ).toBeCloseTo((725.9 + 539.2) / (0.447 + 0.332), 3);
  });
});
