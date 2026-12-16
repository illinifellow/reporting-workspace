"use client";
/**
 * @file workstation/dock/useDockDrag — the pointer-drag controller for moving a
 * dock panel by its pane header (or its edge rail).
 *
 * It owns the transient drag state (which panel is being dragged and the resolved drop
 * target) and exposes
 * handlers the dock root wires to a full-bleed drag "shield" overlay. The shield — not
 * pointer capture — is how the drag survives passing over an iframe: while a drag
 * is active the dock root renders a transparent layer above every panel box that
 * intercepts all pointer moves, so a (possibly cross-origin) iframe can never swallow
 * them.
 *
 * THE POINTER IS NOT REACT STATE. Nothing that renders reads the cursor position — the
 * carried pane is moved by writing its own `transform`, and the hole the layout opens is
 * drawn from the resolved target — so the position lives in a ref and only a CHANGE OF TARGET
 * reaches React. A drag across a pane therefore costs one render at each edge crossing
 * instead of one per pointer move, which is what a 120 Hz pointer was charging the dock
 * before.
 *
 * THE PANE HOPS AT ONCE. There is no waiting and no highlight: the moment the pointer
 * resolves to a new place the dock lays itself out as if the drop had happened there, and
 * the held pane travels into that slot. Releasing keeps it; every abort puts it back.
 * {@link DockTuning.slack} is what keeps the arrangement from flapping — a new place is
 * taken only once the pointer is plainly inside it, not while it sits on the boundary.
 *
 * THE GEOMETRY IS FROZEN AT GRAB TIME. Resolution reads the rectangles measured when the
 * pane was picked up, for the whole gesture. It cannot read the live ones: the layout is
 * REARRANGING as the pane hops, so hit-testing against it would resolve the pointer
 * against slots that only exist because of where the pointer just was, and two zones
 * would chase each other under the cursor.
 *
 * Drop-target resolution hit-tests the pointer, in priority order, against:
 *  1. the RAILS — a COLLAPSED leaf (a rail) is a first-class drop target: dropping
 *     onto it restores that pane and docks the dragged one beside it. Checked first so
 *     a rail sitting in the outer-edge band is still droppable-onto;
 *  2. the dock's OUTER EDGES — a thin fixed band along each side docks the pane to the
 *     far edge of the whole tree (the standard "dock to the side" gesture), except a side
 *     a PINNED pane holds, whose band is closed;
 *  3. the expanded LEAF rectangles — whichever leaf contains the pointer, split on the
 *     NEAREST of its four edges. There is no centre/tabify zone (one pane per leaf, no
 *     stacking), so the whole leaf surface maps to four edge quadrants by
 *     aspect-normalized distance. Leaf bounds are half-open so a boundary pixel belongs
 *     to exactly one leaf. A PINNED leaf is skipped at both stages, so nothing can be
 *     dropped onto it, split off it, or put in its place.
 *
 * PURITY: the drag is mirrored in a ref and every handler hands `setDragState` a plain
 * VALUE. A state updater is invoked during React's render phase and may be replayed, so
 * neither the DOM reads of drop-target resolution nor the `onDrop` commit may live
 * inside one — see {@link useDockDrag}'s `dragStateRef`.
 *
 * Key dependencies: React state/refs, the dock geometry + drop-target types.
 */
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type RefObject,
} from "react";
import {
  DOCK_TUNING,
  type DockDropTarget,
  type DockTuning,
  type DropEdge,
  type PanelId,
  type Rect,
} from "@/modules/dock/types";

/**
 * Re-export of the model-level {@link DockDropTarget} under the drag layer's name,
 * so existing dock-root imports (`DropTarget`) keep resolving.
 */
export type DropTarget = DockDropTarget;

/**
 * A point in dock-root pixels.
 */
export interface Point {
  /** Offset from the dock root's left edge. */
  x: number;
  /** Offset from the dock root's top edge. */
  y: number;
}

/**
 * Collapses a target to a comparable string so two resolutions of the same place are
 * recognised as one and never spend a render.
 *
 * @param target - The resolved target, or `null` for none.
 * @returns A stable key; `""` for no target.
 */
export const targetKey = (target: DropTarget | null): string =>
  !target
    ? ""
    : target.kind === "edge"
      ? `edge:${target.edge}`
      : target.kind === "rail"
        ? `rail:${target.leafId}`
        : `leaf:${target.leafId}:${target.position}`;

/**
 * Live state of an in-progress panel drag. It changes only when the RESOLVED PLACE
 * changes — never with the pointer, which lives in a ref (see the file docstring).
 */
export interface DockDragState {
  /** Panel being dragged. */
  panelId: PanelId;
  /** Currently resolved drop target, or `null` when over no valid target. */
  target: DropTarget | null;
}

/**
 * Inputs for {@link useDockDrag}.
 */
export interface UseDockDragParams {
  /** Ref to the dock root element, used to convert client to root coordinates. */
  rootRef: RefObject<HTMLElement | null>;
  /** Current measured leaf rectangles, keyed by leaf id. */
  rects: Map<string, Rect>;
  /**
   * Ids of leaves that are currently COLLAPSED (rails). A pointer over one resolves to
   * a `rail` drop target (restore + dock beside) rather than a 5-zone leaf. Omitted →
   * nothing is a rail.
   */
  collapsedLeafIds?: ReadonlySet<string>;
  /**
   * Ids of leaves holding a PINNED pane. They are skipped by every stage of the
   * hit-test — as a rail and as a leaf alike — so no drop can land on one, split one, or
   * take its place. Omitted → nothing is pinned.
   */
  pinned?: ReadonlySet<string>;
  /**
   * Root edges whose outer-edge band is CLOSED, because a pinned pane already holds that
   * side of the dock. A pointer in a closed band falls through to the leaf hit-test
   * rather than resolving to the edge. Omitted → every edge is open.
   */
  blocked?: ReadonlySet<DropEdge>;
  /** Called on a committed drop to apply the move to the layout model. */
  onDrop: (panelId: PanelId, target: DropTarget) => void;
  /**
   * Predicate: would dropping `panelId` on `target` leave the layout unchanged?
   * Such targets are treated as NO target at all — no hop, no drop — so the layout never
   * opens a hole where the pane already is (e.g. "splitting" a leaf that holds only that
   * one pane, or dropping a rail back onto its own rail). Only
   * the model knows this, so the dock root supplies it; omitted → nothing is
   * redundant.
   */
  isRedundantDrop?: (panelId: PanelId, target: DropTarget) => boolean;
  /**
   * The engine's behaviour knobs. Only `slack` (the anti-flap margin) and `edge` (the
   * outer-edge band, a reach rather than a drawing — nothing is painted there) are read
   * here. Omitted → {@link DOCK_TUNING}.
   */
  tuning?: DockTuning;
}

/**
 * Return value of {@link useDockDrag}.
 */
export interface UseDockDragResult {
  /** Current drag state, or `null` when no drag is active. */
  dragState: DockDragState | null;
  /** Begins a drag for a panel from a pointer-down at the given client point. */
  beginDrag: (panelId: PanelId, clientX: number, clientY: number) => void;
  /**
   * Updates the drag from a pointer move at the given client point.
   *
   * @returns The pointer in DOCK-ROOT pixels, so the caller can move the carried pane
   *   without a measurement of its own; `null` when the dock root was never measured and
   *   there is no root space to answer in.
   */
  updateDrag: (clientX: number, clientY: number) => Point | null;
  /**
   * The live drag as it stands RIGHT NOW, ahead of the render {@link updateDrag}
   * scheduled. A release resolves its own point synchronously, so the caller needs the
   * target that resolution produced before {@link endDrag} commits it.
   */
  peek: () => DockDragState | null;
  /**
   * Commits the drag on a normal pointer-up: the pane stays in the place the layout has
   * been holding open for it, or — with nothing resolved — in its own slot.
   */
  endDrag: () => void;
  /**
   * ABORTS the drag without committing — clears the state and does NOT fire
   * {@link UseDockDragParams.onDrop}. Used for every interrupted end: pointer-cancel, an
   * Escape keypress, or a window blur (alt-tab), so a drag broken off abnormally never
   * leaves a pane hanging or a hole standing open.
   */
  cancelDrag: () => void;
}

/**
 * Pointer-drag controller for relocating dock panels.
 *
 * `beginDrag` seeds the state from the header/rail pointer-down; `updateDrag`
 * (driven by the shield's `pointermove`) recomputes the pointer position and the
 * hovered drop target; `endDrag` (shield `pointerup`) fires
 * {@link UseDockDragParams.onDrop} when a target was resolved and clears the
 * state. A drag with no resolved target (e.g. a plain click on the header)
 * commits nothing.
 *
 * `pointercancel` is a DIFFERENT ending and is bound to `cancelDrag`, not to
 * `endDrag`: the browser cancels a pointer when the gesture was taken away from
 * the page, which is not the reader letting go over a target, so it clears the
 * carry and commits nothing even where a target was resolved.
 *
 * @param params - Root ref, current geometry, the rails and the drop callback.
 * @returns The drag state and the begin/update/end handlers.
 */
export const useDockDrag = ({
  rootRef,
  rects,
  collapsedLeafIds,
  pinned,
  blocked,
  onDrop,
  isRedundantDrop,
  tuning = DOCK_TUNING,
}: UseDockDragParams): UseDockDragResult => {
  const [dragState, setDragState] = useState<DockDragState | null>(null);
  /**
   * The live drag, mirrored outside React state. A `useState` updater runs in the render
   * phase and may be replayed, so no handler may resolve or commit inside one: every
   * handler reads the drag from this ref and hands `setDragState` a plain value.
   */
  const dragStateRef = useRef<DockDragState | null>(null);
  /**
   * The dock root's rectangle, read ONCE per gesture. It cannot move while a pane is
   * being dragged except on a window resize, which refreshes it — and reading it on
   * every move forced a layout in the middle of a stream of style writes, which is the
   * cheapest way there is to make a drag stutter.
   */
  const rootRectRef = useRef<{
    left: number;
    top: number;
    width: number;
    height: number;
  } | null>(null);
  /**
   * The rectangles the gesture resolves against: whatever was measured when the pane was
   * picked up, held for the whole gesture. See the file docstring — the live map is
   * rearranging underneath and cannot be hit-tested.
   */
  const frozenRectsRef = useRef<Map<string, Rect>>(rects);
  const frozenRailsRef = useRef<ReadonlySet<string> | undefined>(
    collapsedLeafIds,
  );
  /** The pinned leaves the gesture skips, frozen with the rest of the geometry. */
  const frozenPinnedRef = useRef<ReadonlySet<string> | undefined>(pinned);
  /** Publishes a drag state to both the handler-facing ref and React's render state. */
  const commitDragState = useCallback((next: DockDragState | null) => {
    dragStateRef.current = next;
    setDragState(next);
  }, []);
  /** Re-reads the dock root's rectangle (gesture start, and on a window resize). */
  const readRootRect = useCallback(() => {
    const rect = rootRef.current?.getBoundingClientRect();
    rootRectRef.current = rect
      ? {
          left: rect.left,
          top: rect.top,
          width: rect.width,
          height: rect.height,
        }
      : null;
  }, [rootRef]);
  /**
   * Resolves the drop target for a dock-root-relative point, and HOW PLAINLY the point
   * is inside it: a collapsed-leaf rail first, then the dock's outer-edge band, then the
   * hovered expanded leaf's edge.
   *
   * `depth` is the distance in pixels from the point to the nearest boundary of the zone
   * it resolved to — the smaller of how far it is inside the zone's own rectangle and by
   * how much the winning edge beats the runner-up. A hop is taken only once that clears
   * {@link DockTuning.slack}, which keeps a pointer resting on a boundary from flapping the
   * whole arrangement between two shapes.
   *
   * @param x - Point's offset from the dock root's left edge.
   * @param y - Point's offset from the dock root's top edge.
   * @returns The zone and its depth; `depth` is `Infinity` where the notion does not
   *   apply, and the target is `null` when the point resolves to nothing.
   */
  const resolveTarget = useCallback(
    (x: number, y: number): { target: DropTarget | null; depth: number } => {
      const frozen = frozenRectsRef.current;
      const rails = frozenRailsRef.current;
      const fixed = frozenPinnedRef.current;
      const inRect = (rect: Rect) =>
        x >= rect.left &&
        x < rect.left + rect.width &&
        y >= rect.top &&
        y < rect.top + rect.height;
      /** How far inside a rectangle the point sits, in pixels. */
      const insetOf = (rect: Rect) =>
        Math.min(
          x - rect.left,
          rect.left + rect.width - x,
          y - rect.top,
          rect.top + rect.height - y,
        );
      // 1. Rails — a collapsed leaf is a real drop target (restore + dock beside).
      if (rails)
        for (const [leafId, rect] of frozen)
          if (rails.has(leafId) && !fixed?.has(leafId) && inRect(rect))
            return { target: { kind: "rail", leafId }, depth: insetOf(rect) };
      // 2. Outer edges of the whole dock — dock the pane to the far side.
      const rootRect = rootRectRef.current;
      if (rootRect) {
        const { width, height } = rootRect;
        const outer: { edge: DropEdge; distance: number }[] = [
          { edge: "left", distance: x },
          { edge: "right", distance: width - x },
          { edge: "top", distance: y },
          { edge: "bottom", distance: height - y },
        ];
        // A SIDE A PINNED PANE HOLDS IS NOT AN EDGE TO DOCK AGAINST. Left open, the band
        // along the worklist's own side would land a pane to the left of it and push it
        // off the edge it is fixed to.
        const open = outer.filter(({ edge }) => !blocked?.has(edge));
        const nearestOuter = open.length
          ? open.reduce((nearest, candidate) =>
              candidate.distance < nearest.distance ? candidate : nearest,
            )
          : null;
        if (
          nearestOuter &&
          nearestOuter.distance >= 0 &&
          nearestOuter.distance < tuning.edge
        )
          return {
            target: { kind: "edge", edge: nearestOuter.edge },
            // How far inside the band, measured from its inner lip.
            depth: tuning.edge - nearestOuter.distance,
          };
      }
      // 3. Expanded leaf split — half-open bounds so a boundary pixel belongs to one
      // leaf; the nearest of the four edges wins (aspect-normalized), no centre/tabify.
      for (const [leafId, rect] of frozen) {
        if (rails?.has(leafId) || fixed?.has(leafId) || !inRect(rect)) continue;
        const fractionX = (x - rect.left) / rect.width;
        const fractionY = (y - rect.top) / rect.height;
        const edges: { position: DropEdge; distance: number }[] = [
          { position: "left", distance: fractionX },
          { position: "right", distance: 1 - fractionX },
          { position: "top", distance: fractionY },
          { position: "bottom", distance: 1 - fractionY },
        ];
        const ranked = [...edges].sort(
          (one, two) => one.distance - two.distance,
        );
        // The quadrant's own boundary is where the winner and the runner-up tie, so the
        // margin between them — back in pixels, on the shorter side, which is the axis
        // that boundary runs along — is how far inside the quadrant the point is.
        const span = Math.min(rect.width, rect.height);
        return {
          target: { kind: "leaf", leafId, position: ranked[0].position },
          depth: Math.min(
            insetOf(rect),
            ((ranked[1].distance - ranked[0].distance) * span) / 2,
          ),
        };
      }
      return { target: null, depth: Infinity };
    },
    [blocked, tuning.edge],
  );
  /**
   * Geometric target for a point, with redundant self-drops discarded so the pane is
   * never sent to the place it already occupies.
   */
  const resolveDropFor = useCallback(
    (panelId: PanelId, x: number, y: number) => {
      const found = resolveTarget(x, y);
      if (found.target && isRedundantDrop?.(panelId, found.target))
        return { target: null, depth: found.depth };
      return found;
    },
    [resolveTarget, isRedundantDrop],
  );
  /**
   * Converts a client point into dock-root-relative coordinates, or `null` when the root
   * was never measured — client pixels handed back as root pixels are a different
   * coordinate system, and every hit-test and every carried box would be off by the
   * dock's own offset without anything saying so.
   */
  const toRootPoint = useCallback(
    (clientX: number, clientY: number): Point | null => {
      const rootRect = rootRectRef.current;
      if (!rootRect) return null;
      return { x: clientX - rootRect.left, y: clientY - rootRect.top };
    },
    [],
  );
  const beginDrag = useCallback(
    (panelId: PanelId, clientX: number, clientY: number) => {
      readRootRect();
      // The arrangement as it stands at the moment of the grab is what the whole gesture
      // resolves against — see the file docstring.
      frozenRectsRef.current = rects;
      frozenRailsRef.current = collapsedLeafIds;
      frozenPinnedRef.current = pinned;
      const pointer = toRootPoint(clientX, clientY);
      commitDragState({
        panelId,
        target: pointer
          ? resolveDropFor(panelId, pointer.x, pointer.y).target
          : null,
      });
    },
    [
      collapsedLeafIds,
      commitDragState,
      pinned,
      readRootRect,
      rects,
      resolveDropFor,
      toRootPoint,
    ],
  );
  const updateDrag = useCallback(
    (clientX: number, clientY: number): Point | null => {
      const pointer = toRootPoint(clientX, clientY);
      const current = dragStateRef.current;
      if (!pointer || !current) return pointer;
      const { target, depth } = resolveDropFor(
        current.panelId,
        pointer.x,
        pointer.y,
      );
      if (targetKey(target) === targetKey(current.target)) return pointer;
      // THE MARGIN IS WHAT STOPS THE FLAPPING. A hop is instant, so a pointer sitting on
      // a boundary would otherwise resolve to one side and then the other with the noise
      // of the hand, and the entire arrangement would swap back and forth under it.
      if (depth < tuning.slack) return pointer;
      commitDragState({ ...current, target });
      return pointer;
    },
    [commitDragState, resolveDropFor, toRootPoint, tuning.slack],
  );
  const endDrag = useCallback(() => {
    const finished = dragStateRef.current;
    commitDragState(null);
    if (!finished) return;
    // THE PANE STAYS WHERE IT IS. It has been standing in the place it would land since
    // the moment it hopped there, so a release commits that place and nothing moves; with
    // no place resolved it never left its own slot, and nothing is committed at all.
    // The drop is committed HERE — in the event handler, exactly once — never inside a
    // state updater (see `dragStateRef`).
    if (finished.target) onDrop(finished.panelId, finished.target);
  }, [commitDragState, onDrop]);
  const cancelDrag = useCallback(() => {
    commitDragState(null);
  }, [commitDragState]);
  /**
   * While a drag is active, abort it on any abnormal interruption — a window blur, an
   * Escape keypress, a document-level pointer-cancel — so a pane can never get stuck when
   * the drag does not end with a pointer-up on the shield. A window resize re-reads the
   * cached root rectangle. Bound only while dragging.
   *
   * `lostpointercapture` is deliberately NOT one of them: the header releases its capture
   * the instant it hands the drag to the shield, and listening for that cancelled the
   * drag one instant after it began. Nothing is lost — a pointer taken away raises
   * `pointercancel`, focus loss raises `blur`, a release anywhere raises `pointerup`.
   */
  const isDragging = dragState !== null;
  useEffect(() => {
    if (!isDragging) return undefined;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") cancelDrag();
    };
    // A RELEASE THE SHIELD NEVER SEES STILL ENDS THE DRAG. The shield covers the dock and
    // nothing above it, so letting go over the top bar, the status bar or outside the
    // window left the pane held with no way to put it down. This ends it on the same
    // terms as any other release; the shield's own handler has already run by then and
    // this finds nothing left to do.
    window.addEventListener("pointerup", endDrag);
    window.addEventListener("blur", cancelDrag);
    window.addEventListener("resize", readRootRect);
    document.addEventListener("keydown", onKeyDown);
    document.addEventListener("pointercancel", cancelDrag);
    return () => {
      window.removeEventListener("pointerup", endDrag);
      window.removeEventListener("blur", cancelDrag);
      window.removeEventListener("resize", readRootRect);
      document.removeEventListener("keydown", onKeyDown);
      document.removeEventListener("pointercancel", cancelDrag);
    };
  }, [isDragging, cancelDrag, endDrag, readRootRect]);
  const peek = useCallback(() => dragStateRef.current, []);
  return { dragState, beginDrag, updateDrag, endDrag, cancelDrag, peek };
};
