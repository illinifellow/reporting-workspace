"use client";
/**
 * @file workstation/dock/dockSplit — the skeleton renderer for a {@link DockSplit}
 * and the draggable resize dividers between its children.
 *
 * The rendered tree IS the normalized model tree: there are no synthetic render
 * nodes, so every divider maps to a concrete real boundary `{ split.id, index }`
 * between two model children. Live (expanded) children are sized DIRECTLY from their
 * stored size fractions (`flex-basis: fraction%`), so model and render agree and a
 * divider drag tracks the pointer 1:1; only fillable subtrees carry `flex-grow`, so
 * a non-filling pane never balloons.
 *
 * A COLLAPSED leaf renders as a fixed-width vertical rail cell IN PLACE (keeping its
 * slot and fraction). Because a collapsed member of a COLUMN would flow as a short
 * wide bar, a column that holds a collapsed leaf lays its children out HORIZONTALLY —
 * each rail a fixed-width strip and each run of live members a vertical stack beside
 * them — so every minified pane stays a vertical rail. This is a pure CSS/DOM concern:
 * it adds no model node and no id, so the dividers still bind to the real column
 * boundaries (rail-adjacent ones inert).
 *
 * Dragging a resizable divider is an OWNED gesture (see {@link armThresholdDrag}): it
 * starts only past a threshold (never on hover), recomputes the transfer from the
 * CURRENT model split each move (aborting if the shape changed), and always tears
 * down. It grows the nearest flexible pane on the expanding side and draws the size
 * from the nearest flexible pane WITH ROOM on the other side, cascading past any
 * fixed rails and floor-locked panes (see {@link cascadeBoundaryResize}).
 *
 * Key dependencies: React, {@link DockLeafSlot}, the pure layout model, the shared
 * threshold-gesture primitive, the dock type vocabulary, the dock CSS module.
 */
import {
  Fragment,
  useRef,
  type CSSProperties,
  type PointerEvent as ReactPointerEvent,
} from "react";
import classnames from "classnames";
import { DockLeafSlot } from "@/modules/dock/dockLeaf";
import {
  boundaryResizable,
  cascadeBoundaryResize,
  childFloors,
  collectLeaves,
  nearestFlexibleIndex,
  nearestShrinkableIndex,
} from "@/modules/dock/layoutModel";
import { armThresholdDrag } from "@/modules/dock/thresholdGesture";
import {
  DOCK_TUNING,
  type DockFloor,
  type DockNode,
  type DockSplit,
} from "@/modules/dock/types";
import styles from "@/modules/dock/index.module.scss";

/**
 * Shared empty content-leaf set used as the default when none is threaded in, so a
 * recursive render can never dereference `undefined`.
 *
 * Module-level and shared on purpose: a fresh `new Set()` per render would be a new
 * reference every time and would defeat any identity comparison downstream. Immutable
 * by TYPE (`ReadonlySet`) rather than by `Object.freeze`, which does not restrain a
 * `Set` in any case — freezing seals properties, and `add` mutates internal slots.
 */
const EMPTY_CONTENT_LEAF_IDS: ReadonlySet<string> = new Set<string>();

/** Shared empty non-fillable-panel set default, on the same terms. */
const EMPTY_NON_FILLABLE: ReadonlySet<string> = new Set<string>();

/**
 * The flex cells of one split container, in document order — the dividers between them
 * skipped. Where their count equals the split's child count they stand one to one
 * against the model's children and may be addressed by index.
 *
 * @param container - The flex container a divider sits in.
 * @returns That container's cells.
 */
const liveCells = (container: HTMLElement): HTMLElement[] =>
  Array.from(container.children).filter(
    (element): element is HTMLElement =>
      element instanceof HTMLElement &&
      element.classList.contains(styles.splitCell),
  );

/**
 * Pixels the seam moves per unit of share transferred between two panes of a split.
 *
 * A pane that does not grow renders as its basis (shrunk in proportion only when the bases
 * overflow), and the pane beside it takes whatever it gives up or gains, so the seam moves by that
 * pane's own pixels per unit of its share. Only when both grow is it the pair's pixels over the
 * pair's share. MEASURED 2026-09-23: with the viewer folded to a rail the worklist (never grows)
 * sat beside a column taking all the free width; the pair measure put 2897 px on a unit that moves
 * 1652, and the seam followed the pointer at 57%.
 *
 * @param input.fractions - Every child's share.
 * @param input.lengths - Every child's rendered length along the axis, in pixels.
 * @param input.growable - Whether each child grows into free space.
 * @param input.growIndex - The pane the transfer grows.
 * @param input.shrinkIndex - The pane it draws from.
 * @returns Pixels per unit of share, `> 0` when the pair has any share.
 */
export const seamPxPerFraction = ({
  fractions,
  lengths,
  growable,
  growIndex,
  shrinkIndex,
}: {
  fractions: readonly number[];
  lengths: readonly number[];
  growable: readonly boolean[];
  growIndex: number;
  shrinkIndex: number;
}): number => {
  for (const index of [growIndex, shrinkIndex])
    if (!growable[index] && (fractions[index] ?? 0) > 0)
      return (lengths[index] ?? 0) / fractions[index];
  const pairShare = (fractions[growIndex] ?? 0) + (fractions[shrinkIndex] ?? 0);
  return pairShare > 0
    ? ((lengths[growIndex] ?? 0) + (lengths[shrinkIndex] ?? 0)) / pairShare
    : 0;
};

/**
 * Resolves a split by id from the CURRENT model root. Passed down so the live resize
 * gesture can re-read the split it is dragging on every move, detecting a mid-gesture
 * structural change instead of replaying a stale snapshot.
 */
export type ResolveSplit = (splitId: string) => DockSplit | null;

/**
 * Reports whether a subtree contains at least one leaf that currently holds mounted
 * content. Drives divider suppression: a splitter is only drawn where it separates
 * content, so contentless leaves (the idle empty canvas) merge into one seamless
 * region with no stray lines.
 *
 * @param node - Subtree to inspect.
 * @param contentLeafIds - Ids of leaves that currently have content.
 * @returns `true` when any leaf in the subtree has content.
 */
export const subtreeHasContent = (
  node: DockNode,
  contentLeafIds: ReadonlySet<string>,
): boolean =>
  collectLeaves(node).some((leaf) => contentLeafIds?.has(leaf.id) ?? false);

/**
 * Reports whether a subtree contains at least one EXPANDED (live) leaf — an all-rail
 * block has none, so it is content-sized and never balloons to fill.
 *
 * @param node - Subtree to inspect.
 * @returns `true` when any leaf in the subtree is expanded.
 */
export const hasLivePane = (node: DockNode): boolean =>
  node.kind === "leaf"
    ? !node.collapsed
    : node.children.some((child) => hasLivePane(child));

/**
 * Reports whether a subtree contains a live leaf whose panel is ALLOWED to fill spare
 * space (a pane may opt out). Only such subtrees carry `flex-grow`.
 *
 * @param node - Subtree to inspect.
 * @param nonFillable - Panel ids that must not grow to fill.
 * @returns `true` when the subtree can fill spare space.
 */
export const hasFillablePane = (
  node: DockNode,
  nonFillable: ReadonlySet<string>,
): boolean =>
  node.kind === "leaf"
    ? !node.collapsed && node.panels.some((id) => !nonFillable.has(id))
    : node.children.some((child) => hasFillablePane(child, nonFillable));

/**
 * State of an in-flight divider resize, held in a ref (one active drag at a time) so
 * the streaming move handler recomputes incrementally without React state churn.
 */
interface ActiveResize {
  /** Real model split whose sizes the drag transfers. */
  splitId: string;
  /** The child index the dragged divider precedes (its concrete model boundary). */
  boundaryIndex: number;
  /** Whether the drag tracks the pointer's Y (a column seam) or X (a row seam). */
  isVertical: boolean;
  /** Pointer coordinate (along the drag axis) at the previous move — the delta base. */
  lastPos: number;
  /** The split's child count at drag start; a change aborts the gesture. */
  childCount: number;
  /** Latest pointer position, consumed by the next frame. */
  pending: { x: number; y: number } | null;
  /** The scheduled frame that will consume {@link ActiveResize.pending}, if any. */
  frame: number | null;
  /** The fractions written by hand so far, committed to the model when the drag ends. */
  sizes: number[] | null;
  /**
   * The pixels-per-fraction of the pair the transfer runs between, and which pair that
   * is. Measuring it forces a layout, and it cannot change while the same two panes are
   * exchanging size — their combined pixels and combined fraction are both fixed — so it
   * is read once and re-read only when the cascade moves on to another pair.
   */
  ratio: number | null;
  pair: string;
  /** How far the press was from the seam's centre, px, so a snap moves the seam, not the hand. */
  grabOffset: number;
  /** Whether the last frame snapped, so the bar brightens once per snap, not every frame. */
  snapped: boolean;
}

/**
 * A segment of a collapsed-bearing column laid out horizontally: either a single
 * collapsed leaf drawn as a rail, or a run of consecutive live members drawn as a
 * vertical stack. Each carries the MODEL indices it spans so dividers still bind to
 * real column boundaries.
 */
type ColumnSegment =
  | { kind: "rail"; child: DockNode; index: number }
  | {
      kind: "live";
      members: { child: DockNode; index: number }[];
      startIndex: number;
    };

/**
 * Splits a column's children into rail segments and runs of live members, in order,
 * so a column holding a collapsed leaf can be laid out horizontally (rails as vertical
 * strips, live runs stacked beside them) without a synthetic tree.
 *
 * @param split - The column split (known to hold ≥1 collapsed leaf).
 * @returns The ordered segments spanning every child.
 */
export const buildColumnSegments = (split: DockSplit): ColumnSegment[] => {
  const segments: ColumnSegment[] = [];
  let run: { child: DockNode; index: number }[] = [];
  let runStart = -1;
  const flush = () => {
    if (run.length === 0) return;
    segments.push({ kind: "live", members: run, startIndex: runStart });
    run = [];
    runStart = -1;
  };
  split.children.forEach((child, index) => {
    if (child.kind === "leaf" && child.collapsed) {
      flush();
      segments.push({ kind: "rail", child, index });
    } else {
      if (run.length === 0) runStart = index;
      run.push({ child, index });
    }
  });
  flush();
  return segments;
};

/**
 * Props shared by the recursive skeleton renderer.
 */
export interface DockSplitBoxProps {
  /** The split to render. Leaves never arrive here — {@link renderDockChild} sends
   * those to `DockLeafSlot` instead, so this is always an interior node. */
  split: DockSplit;
  /** Registers a leaf slot element for measurement. */
  registerSlot: (leafId: string, element: HTMLDivElement | null) => void;
  /**
   * Commits a split's new size fractions to the model. Called ONCE, when a divider drag
   * ends — the drag itself moves the seam by hand (see {@link DockSplitBoxProps.onResizeSync}).
   */
  onResizeSplit: (splitId: string, sizes: number[]) => void;
  /** Raised for the whole length of a divider drag, lowered when it ends. */
  onResizeLive: (live: boolean) => void;
  /**
   * "The seam has just been moved by hand — put the pane boxes back over their slots."
   * The dock root answers by measuring the slots and writing the boxes' geometry
   * directly, so a seam drag costs one layout pass per frame and no React render at all.
   */
  onResizeSync: () => void;
  /** Re-reads a split by id from the current model (for the live resize gesture). */
  resolveSplit: ResolveSplit;
  /**
   * Ids of leaves that currently hold content, used to suppress stray dividers.
   * Optional + defaulted so a recursive render can never receive `undefined`.
   */
  contentLeafIds?: ReadonlySet<string>;
  /**
   * Panel ids that must NOT grow to fill spare width. Optional +
   * defaulted so a recursive render never sees `undefined`.
   */
  nonFillablePanelIds?: ReadonlySet<string>;
  /**
   * Smallest share of the split a child may be dragged down to: one number for every
   * pane, or the dock's own rule asked per split — which is how a pane's declared
   * minimum width reaches the seam. Optional + defaulted so a recursive render never
   * sees `undefined`.
   */
  floor?: DockFloor;
  /**
   * Where a dragged seam snaps: `targets` gives the candidate seam positions of a boundary as
   * fractions of its split's length (from the split's start), `distance` how near in px the
   * seam must come. Absent, seams never snap.
   */
  snap?: DockSnap;
  /** Pointer travel (px) before a press on a seam turns into a resize. */
  dragThreshold: number;
}

/** The seam-snapping rule a split box is handed. */
export interface DockSnap {
  /** Snap distance in px; `0` turns snapping off. */
  distance: number;
  /** How long (ms) the seam bar stays brightened after it snaps. */
  flash: number;
  /**
   * @param split - The split being resized.
   * @param boundaryIndex - Index of the child the seam precedes.
   * @param sizes - The children's current shares.
   * @returns Candidate seam positions as fractions of the split's length.
   */
  targets: (
    split: DockSplit,
    boundaryIndex: number,
    sizes: number[],
  ) => number[];
}

/**
 * Pulls a seam position onto the nearest snap target within reach.
 *
 * @param position - Seam position along the axis, px from the split's start.
 * @param length - The split's length along the axis, px.
 * @param targets - Candidate positions as fractions of the length.
 * @param distance - Reach in px.
 * @returns The snapped position, or `null` when no target is within reach.
 */
export const snapSeam = (
  position: number,
  length: number,
  targets: readonly number[],
  distance: number,
): number | null => {
  if (distance <= 0 || length <= 0) return null;
  let best: number | null = null;
  for (const fraction of targets) {
    if (!(fraction > 0 && fraction < 1)) continue;
    const candidate = fraction * length;
    const gap = Math.abs(candidate - position);
    if (gap <= distance && (best === null || gap < Math.abs(best - position)))
      best = candidate;
  }
  return best;
};

/**
 * Renders any dock node in the skeleton layer: a nested split or a leaf slot.
 *
 * @param node - Node to render.
 * @param gear - The registrar and the three resize callbacks, threaded down unchanged.
 * @param contentLeafIds - Ids of leaves that currently hold content.
 * @param nonFillablePanelIds - Panel ids that must not grow to fill.
 * @returns The node's skeleton element.
 */
export const renderDockChild = (
  node: DockNode,
  gear: Pick<
    DockSplitBoxProps,
    | "registerSlot"
    | "onResizeSplit"
    | "onResizeLive"
    | "onResizeSync"
    | "resolveSplit"
    | "floor"
    | "snap"
    | "dragThreshold"
  >,
  contentLeafIds: ReadonlySet<string> = EMPTY_CONTENT_LEAF_IDS,
  nonFillablePanelIds: ReadonlySet<string> = EMPTY_NON_FILLABLE,
) =>
  node.kind === "leaf" ? (
    <DockLeafSlot
      leaf={node}
      registerSlot={gear.registerSlot}
      hasContent={contentLeafIds.has(node.id)}
      collapsed={!!node.collapsed}
    />
  ) : (
    <DockSplitBox
      split={node}
      {...gear}
      contentLeafIds={contentLeafIds}
      nonFillablePanelIds={nonFillablePanelIds}
    />
  );

/**
 * Recursive flex renderer for a split and its resize dividers.
 *
 * @param props - {@link DockSplitBoxProps}.
 * @returns The split's skeleton element.
 */
const DockSplitBox = ({
  split,
  registerSlot,
  onResizeSplit,
  onResizeLive,
  onResizeSync,
  resolveSplit,
  contentLeafIds = EMPTY_CONTENT_LEAF_IDS,
  nonFillablePanelIds = EMPTY_NON_FILLABLE,
  floor = DOCK_TUNING.floor,
  snap,
  dragThreshold,
}: DockSplitBoxProps) => {
  const gear = {
    registerSlot,
    onResizeSplit,
    onResizeLive,
    onResizeSync,
    resolveSplit,
    floor,
    snap,
    dragThreshold,
  };
  const isRow = split.direction === "row";
  const hasCollapsedChild = split.children.some(
    (child) => child.kind === "leaf" && !!child.collapsed,
  );
  /** A column holding a collapsed member lays its children out horizontally. */
  const collapsedColumn = !isRow && hasCollapsedChild;
  /** Per-model-child content flags — a divider is drawn only where it borders content. */
  const childHasContent = split.children.map((child) =>
    subtreeHasContent(child, contentLeafIds),
  );
  const activeResizeRef = useRef<ActiveResize | null>(null);

  /**
   * Fraction-basis flex for a live child (grow only when it may fill).
   *
   * THE GROW IS THE FRACTION, NOT 1. The space a folded rail gives up is shared out by grow; with
   * a grow of 1 every open pane took an EQUAL cut of it, so a narrow pane beside a wide one came
   * out far wider than its share and a seam drag moved only the basis under that fixed bonus.
   * Growing by the fraction keeps every open pane at its share of the open width. It is stated in
   * percent: grows that sum below 1 hand out only that part of the free space, which left the
   * row short of the dock's edge.
   */
  const liveCellFlex = (child: DockNode, fraction: number): string =>
    `${hasFillablePane(child, nonFillablePanelIds) ? (fraction * 100).toFixed(4) : 0} 1 ${(fraction * 100).toFixed(4)}%`;

  /**
   * Converts a pixel span into a size-fraction span for a divider drag between the
   * grow pane and its (nearest, cascading) shrink source, so a pointer delta maps 1:1
   * to the grabbed seam, through {@link seamPxPerFraction} when the cells stand one to one — the two live panes the transfer moves, excluding any fixed
   * rail between them. When the split's DOM cells map 1:1 to its children those cells
   * are `cells[grow]`/`cells[shrink]` (possibly non-adjacent across a rail); else it
   * falls back to the two immediate divider siblings, or the container length.
   *
   * @param container - The flex container the divider sits in.
   * @param dividerEl - The divider element (for the sibling fallback).
   * @param current - The current model split.
   * @param growIndex - The pane the transfer grows.
   * @param shrinkIndex - The first pane the transfer draws from.
   * @param isVertical - Whether the drag axis is Y.
   * @returns Pixels spanned by one unit of size-fraction, always `> 0`. The fallbacks
   *   are ordered by precision, not by certainty: the two measured panes when the
   *   transfer is between neighbours, otherwise the container's own length — never
   *   `0`, since a zero would make the drag divide by nothing.
   */
  const measurePxPerFraction = (
    container: HTMLElement,
    dividerEl: HTMLElement,
    current: DockSplit,
    growIndex: number,
    shrinkIndex: number,
    isVertical: boolean,
  ): number => {
    const pairTotal =
      (current.children[growIndex]?.size ?? 0) +
      (current.children[shrinkIndex]?.size ?? 0);
    const containerLength = isVertical
      ? container.clientHeight
      : container.clientWidth;
    if (pairTotal <= 0) return containerLength;
    const dim = (element: HTMLElement) =>
      isVertical ? element.offsetHeight : element.offsetWidth;
    const cells = liveCells(container);
    if (
      cells.length === current.children.length &&
      cells[growIndex] &&
      cells[shrinkIndex]
    )
      return seamPxPerFraction({
        fractions: current.children.map((child) => child.size ?? 0),
        lengths: cells.map(dim),
        growable: current.children.map((child) =>
          hasFillablePane(child, nonFillablePanelIds),
        ),
        growIndex,
        shrinkIndex,
      });
    // Cells not one to one: a pane that does not grow moves the seam by the container's length.
    if (
      !hasFillablePane(current.children[growIndex], nonFillablePanelIds) ||
      !hasFillablePane(current.children[shrinkIndex], nonFillablePanelIds)
    )
      return containerLength;
    const prev = dividerEl.previousElementSibling;
    const next = dividerEl.nextElementSibling;
    if (
      Math.abs(growIndex - shrinkIndex) === 1 &&
      prev instanceof HTMLElement &&
      next instanceof HTMLElement
    )
      return (dim(prev) + dim(next)) / pairTotal;
    return containerLength;
  };

  /**
   * Arms the owned resize gesture on a divider (see the file docstring). The gesture
   * starts only past the threshold, recomputes from the LIVE model each move, aborts
   * on a mid-drag shape change, and always tears down.
   *
   * @param event - The divider pointer-down.
   * @param boundaryIndex - Real model boundary the divider sits on (child index).
   * @param isVertical - Whether the drag tracks the pointer's Y (a column seam).
   */
  const beginResize = (
    event: ReactPointerEvent<HTMLDivElement>,
    boundaryIndex: number,
    isVertical: boolean,
  ) => {
    if (event.button !== 0) return;
    event.preventDefault();
    const dividerEl = event.currentTarget;
    // The seam follows the pointer from where it was PRESSED; starting from the threshold crossing
    // would leave it the threshold's width behind the cursor for the whole drag.
    const pressX = event.clientX;
    const pressY = event.clientY;
    /**
     * One frame of the drag: read the seam's arithmetic from the LIVE model, write the
     * new fractions straight onto the flex cells, and let the dock root put the pane
     * boxes back over their slots. React is not told — the model is committed once, when
     * the drag ends — so the whole gesture costs one layout pass per frame instead of two
     * renders of the entire dock per pointer move.
     */
    const step = (active: ActiveResize) => {
      const point = active.pending;
      active.pending = null;
      if (!point) return true;
      const current = resolveSplit(active.splitId);
      const container = dividerEl.parentElement;
      if (
        !current ||
        !container ||
        current.children.length !== active.childCount
      )
        return false;
      let position = active.isVertical ? point.y : point.x;
      if (snap && snap.distance > 0) {
        const box = container.getBoundingClientRect();
        const start = active.isVertical ? box.top : box.left;
        const length = active.isVertical ? box.height : box.width;
        const sizes =
          active.sizes ?? current.children.map((child) => child.size ?? 0);
        const snapped = snapSeam(
          position - active.grabOffset - start,
          length,
          snap.targets(current, active.boundaryIndex, sizes),
          snap.distance,
        );
        if (snapped !== null) {
          position = start + snapped + active.grabOffset;
          if (!active.snapped) {
            dividerEl.dataset.snapped = "true";
            window.setTimeout(() => {
              delete dividerEl.dataset.snapped;
            }, snap.flash);
          }
        }
        active.snapped = snapped !== null;
      }
      const deltaPx = position - active.lastPos;
      active.lastPos = position;
      if (deltaPx === 0) return true;
      const towardEnd = deltaPx > 0;
      const growIndex = towardEnd
        ? nearestFlexibleIndex(current, active.boundaryIndex - 1, -1)
        : nearestFlexibleIndex(current, active.boundaryIndex, 1);
      // ASKED FOR THE SPLIT BEING DRAGGED, EVERY FRAME. A pane's minimum is a width in
      // px against a split whose length changes as the window does, so a floor captured
      // once would be wrong the moment the dock was resized.
      const floors = childFloors(current, floor);
      const shrinkIndex = nearestShrinkableIndex(
        current,
        towardEnd ? active.boundaryIndex : active.boundaryIndex - 1,
        towardEnd ? 1 : -1,
        floors,
      );
      if (growIndex < 0 || shrinkIndex < 0) return true;
      const pair = `${growIndex}:${shrinkIndex}`;
      if (active.pair !== pair || active.ratio === null) {
        active.pair = pair;
        active.ratio = measurePxPerFraction(
          container,
          dividerEl,
          current,
          growIndex,
          shrinkIndex,
          active.isVertical,
        );
      }
      const pxPerFraction = active.ratio;
      if (pxPerFraction <= 0) return true;
      // The seam moves from where it WAS WRITTEN TO, not from where the model still
      // thinks it is: the model is a whole gesture behind until the commit.
      const written = active.sizes;
      const base = written
        ? {
            ...current,
            children: current.children.map((child, index) => ({
              ...child,
              size: written[index] ?? child.size,
            })),
          }
        : current;
      const sizes = cascadeBoundaryResize(
        base,
        active.boundaryIndex,
        deltaPx / pxPerFraction,
        floors,
      );
      active.sizes = sizes;
      const cells = liveCells(container);
      // A column carrying a rail lays its live members out in nested stacks, so its DOM
      // cells no longer stand one to one against the model's children and none of them
      // can be addressed by index. There the model is written per frame instead.
      if (cells.length !== current.children.length) {
        onResizeSplit(active.splitId, sizes);
        return true;
      }
      current.children.forEach((child, index) => {
        const cell = cells[index];
        if (!cell) return;
        if (child.kind === "leaf" && child.collapsed) return;
        if (!hasLivePane(child)) return;
        cell.style.flex = liveCellFlex(child, sizes[index] ?? 0);
      });
      onResizeSync();
      return true;
    };
    armThresholdDrag(event, {
      threshold: dragThreshold,
      onStart: () => {
        const current = resolveSplit(split.id);
        if (!current) return;
        activeResizeRef.current = {
          splitId: split.id,
          boundaryIndex,
          isVertical,
          lastPos: isVertical ? pressY : pressX,
          childCount: current.children.length,
          pending: null,
          frame: null,
          sizes: null,
          ratio: null,
          pair: "",
          grabOffset: (() => {
            const seam = dividerEl.getBoundingClientRect();
            return isVertical
              ? pressY - (seam.top + seam.height / 2)
              : pressX - (seam.left + seam.width / 2);
          })(),
          snapped: false,
        };
        onResizeLive(true);
      },
      onMove: (clientX, clientY, abort) => {
        const active = activeResizeRef.current;
        if (!active) {
          abort();
          return;
        }
        active.pending = { x: clientX, y: clientY };
        if (active.frame !== null) return;
        if (typeof requestAnimationFrame === "undefined") {
          if (!step(active)) abort();
          return;
        }
        active.frame = requestAnimationFrame(() => {
          active.frame = null;
          if (!step(active)) abort();
        });
      },
      onEnd: () => {
        const active = activeResizeRef.current;
        activeResizeRef.current = null;
        onResizeLive(false);
        if (!active) return;
        if (
          active.frame !== null &&
          typeof cancelAnimationFrame !== "undefined"
        )
          cancelAnimationFrame(active.frame);
        // The last move may still be waiting for its frame; the seam lands where it was let go.
        if (active.pending) step(active);
        if (active.sizes) onResizeSplit(active.splitId, active.sizes);
      },
    });
  };

  /**
   * Renders the divider before a real model boundary. `axis` is the layout axis of the
   * container the divider sits in ("row" ⇒ vertical line dragged along X, "col" ⇒
   * horizontal line dragged along Y). A boundary with no flexible pane reachable on one
   * side (past its rails) is drawn inert; a rail-flanked boundary between two live
   * panes stays resizable.
   *
   * @param boundaryIndex - Real model child index the divider precedes.
   * @param axis - Layout axis of the container the divider is drawn in.
   * @returns The divider element.
   */
  const renderDivider = (boundaryIndex: number, axis: "row" | "col") => {
    const isRowAxis = axis === "row";
    // THE SEAM IS ALWAYS IN THE FLOW. Left out where neither side holds content, it would
    // take its width out of the row on the start screen and give every pane a share of
    // it — a non-filling pane would grow 3px and shrink back the moment one opened. A
    // seam nobody can drag is drawn inert instead, so the geometry is the
    // same whatever the neighbours hold.
    const resizable =
      (childHasContent[boundaryIndex - 1] || childHasContent[boundaryIndex]) &&
      boundaryResizable(split, boundaryIndex);
    return (
      <div
        role={"separator"}
        aria-orientation={isRowAxis ? "vertical" : "horizontal"}
        className={classnames(
          isRowAxis ? styles.dividerVertical : styles.dividerHorizontal,
          { [styles.dividerInert]: !resizable },
        )}
        {...(resizable
          ? {
              onPointerDown: (event: ReactPointerEvent<HTMLDivElement>) =>
                beginResize(event, boundaryIndex, !isRowAxis),
            }
          : {})}
      />
    );
  };

  /**
   * Wraps a rendered child in its flex cell. `style` carries only what is derived from
   * the model (the share the cell is sized from); everything authored — a rail's fixed
   * width, a column pane's floor — arrives as a modifier class.
   */
  const renderCell = (
    child: DockNode,
    style: CSSProperties,
    modifier?: string,
  ) => (
    <div
      className={
        modifier ? `${styles.splitCell} ${modifier}` : styles.splitCell
      }
      style={style}
    >
      {renderDockChild(child, gear, contentLeafIds, nonFillablePanelIds)}
    </div>
  );

  if (collapsedColumn) {
    // Horizontal layout: rails become fixed-width vertical strips; each run of live
    // members becomes a vertical stack beside them.
    const segments = buildColumnSegments(split);
    return (
      <div className={styles.splitRow}>
        {segments.map((segment, segmentIndex) => {
          const boundaryIndex =
            segment.kind === "rail" ? segment.index : segment.startIndex;
          const divider =
            segmentIndex > 0 ? renderDivider(boundaryIndex, "row") : null;
          // A RAIL WITH NOTHING BEHIND IT IS NOT DRAWN. A collapsed pane is a promise that
          // something is folded away there; with no content mounted in it there is nothing
          // to unfold, and the strip stands on the idle canvas as a bar from nowhere.
          if (segment.kind === "rail")
            return contentLeafIds.has(segment.child.id) ? (
              <Fragment key={segment.child.id}>
                {divider}
                {renderCell(segment.child, {}, styles._rail)}
              </Fragment>
            ) : null;
          const segmentFraction = segment.members.reduce(
            (sum, member) => sum + (split.children[member.index]?.size ?? 0),
            0,
          );
          const segmentFillable = segment.members.some((member) =>
            hasFillablePane(member.child, nonFillablePanelIds),
          );
          const outerStyle: CSSProperties = {
            flex: `${segmentFillable ? (segmentFraction * 100).toFixed(4) : 0} 1 ${(segmentFraction * 100).toFixed(4)}%`,
            minWidth: 0,
          };
          if (segment.members.length === 1)
            return (
              <Fragment key={segment.members[0].child.id}>
                {divider}
                {renderCell(segment.members[0].child, outerStyle)}
              </Fragment>
            );
          // A run of ≥2 live members stacks vertically inside the segment; its internal
          // dividers are the real column boundaries between consecutive members.
          const runTotal = segmentFraction || 1;
          return (
            <Fragment key={`live-${segment.startIndex}`}>
              {divider}
              <div className={styles.splitCell} style={outerStyle}>
                <div className={styles.splitColumn}>
                  {segment.members.map((member, memberIndex) => {
                    const fraction = split.children[member.index]?.size ?? 0;
                    const innerStyle: CSSProperties = {
                      flex: `${
                        hasFillablePane(member.child, nonFillablePanelIds)
                          ? ((fraction / runTotal) * 100).toFixed(4)
                          : 0
                      } 1 ${((fraction / runTotal) * 100).toFixed(4)}%`,
                    };
                    return (
                      <Fragment key={member.child.id}>
                        {memberIndex > 0
                          ? renderDivider(member.index, "col")
                          : null}
                        {renderCell(member.child, innerStyle, styles._floor)}
                      </Fragment>
                    );
                  })}
                </div>
              </div>
            </Fragment>
          );
        })}
      </div>
    );
  }

  // Normal layout: children flow along the split's own axis. A collapsed member (only
  // ever in a ROW here) is a fixed-width rail; an all-rail child holds its content
  // size; a live child is sized from its stored fraction (grow only if fillable).
  return (
    <div className={isRow ? styles.splitRow : styles.splitColumn}>
      {split.children.map((child, index) => {
        const fraction = child.size ?? 1 / split.children.length;
        const isRail = child.kind === "leaf" && !!child.collapsed;
        // See the note on the column's rail segments: an empty rail is not drawn at all.
        if (isRail && !contentLeafIds.has(child.id)) return null;
        const style: CSSProperties = isRail
          ? {}
          : !hasLivePane(child)
            ? { flex: "0 0 auto" }
            : { flex: liveCellFlex(child, fraction) };
        const modifier = [
          isRail ? styles._rail : null,
          // Vertical floor: a live pane in a COLUMN can never be dragged shorter than
          // its header + footer bars.
          !isRow && !isRail ? styles._floor : null,
        ]
          .filter(Boolean)
          .join(" ");
        return (
          <Fragment key={child.id}>
            {index > 0 ? renderDivider(index, isRow ? "row" : "col") : null}
            {renderCell(child, style, modifier || undefined)}
          </Fragment>
        );
      })}
    </div>
  );
};
