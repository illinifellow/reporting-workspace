"use client";
/**
 * @file workstation/dock — the dock engine root.
 *
 * Two overlaid layers in one positioned root: a CONTENT layer of absolutely-positioned
 * boxes, one per {@link DockPanelDescriptor}, each mounted ONCE and moved only by
 * restyling it to its leaf slot's measured rectangle; and a SKELETON layer rendering the
 * layout tree as nested flex splits whose leaves are empty geometry slots with the resize
 * seams between them. A pane's box never changes place in the React tree, so an embedded
 * iframe is never reparented and never reloads however the arrangement is rearranged. A
 * minified pane keeps its leaf, its place and its fraction, and a rail is drawn over the
 * slot in its stead.
 *
 * Layout mutations go through the pure model in {@link ./layoutModel}; the drag is driven
 * by {@link ./useDockDrag} over a full-bleed shield that keeps pointer moves away from the
 * iframe. One pane per leaf: no tab stacking, so a drop resolves to an edge split or an
 * outer-edge dock. While a pane is held, the arrangement rebuilds itself as if the drop
 * had happened wherever the pointer is; the pane's own slot stands open as the hole it
 * will land in.
 *
 * NOTHING IS PERSISTED HERE. The live layout is component state and every settled one is
 * announced through {@link DockRootProps.onLayout}; seeding, storage and the reset are the
 * host's, arriving as {@link DockRootProps.layout} and {@link DockRootProps.reset}. Each
 * announcement carries what produced it — a gesture or the dock's own seeding — so the
 * host can tell a reader's arrangement from the one it just handed in.
 *
 * Key dependencies: React, the dock submodules (types, layout model, split/leaf renderers,
 * pane header, rail, drag hook) and the dock CSS module. No i18n: every word arrives
 * as {@link DockRootProps.copy}.
 */
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type ReactNode,
} from "react";
import { renderDockChild } from "@/modules/dock/dockSplit";
import { DockPaneHeader } from "@/modules/dock/dockPaneHeader";
import { PaneNote } from "@/modules/dock/paneNote";
import { DockPaneRail } from "@/modules/dock/dockPaneRail";
import { glide, useJustEnded, useMoveWindow } from "@/modules/dock/motion";
import { DockResizingContext } from "@/modules/dock/resizing";
import {
  maximizePanel,
  resizePanel,
  restoreAll,
  swapPanels,
} from "@/modules/dock/arrange";
import {
  applyDrop,
  collapsePanel,
  collectLeaves,
  expandPanel,
  findLeafById,
  findLeafContaining,
  findSplitById,
  normalize,
  reconcileLayout,
  restoreAbsentPanels,
  sameShares,
  type DockPlace,
  resizeSplit,
} from "@/modules/dock/layoutModel";
import FloatingScrollbar from "@/components/scrollbar";
import { joinPaneSegments } from "@/components/paneSegments";
import { PaneVeil, type PaneVeilNotice } from "@/components/paneVeil";
import { areRectMapsEqual } from "@/modules/dock/rectGeometry";
import {
  EMPTY_RAIL_ATTENTION,
  haveSameIds,
  resolveRailAttention,
} from "@/modules/dock/railAttention";
import {
  targetKey,
  useDockDrag,
  type DockDragState,
  type DropTarget,
} from "@/modules/dock/useDockDrag";
import { DOCK_TUNING } from "@/modules/dock/types";
import type {
  DockCommand,
  DockCopy,
  DockNode,
  DockPanelDescriptor,
  DockSource,
  DockSplit,
  DockState,
  DockTuning,
  DropEdge,
  PanelId,
  Rect,
} from "@/modules/dock/types";
import styles from "@/modules/dock/index.module.scss";
import chromeStyles from "@/modules/dock/chrome.module.scss";

/** Every outer edge of the dock root, in the order a blocked-edge sweep walks them. */
const ALL_EDGES: readonly DropEdge[] = ["left", "right", "top", "bottom"];

/** The edge across the dock from each one. */
const OPPOSITE: Readonly<Record<DropEdge, DropEdge>> = {
  left: "right",
  right: "left",
  top: "bottom",
  bottom: "top",
};

/**
 * A measurement already taken: the dock root's own rect, and every connected slot's rect
 * expressed relative to it. Handed from `measure` to `syncBoxes` so the pass reads the
 * layout ONCE — the write of `--paneHead` between them would otherwise force a second.
 */
interface MeasuredSlots {
  /** The dock root's viewport rect, as `snapRect` needs it. */
  root: DOMRect;
  /** Each connected slot's rect, root-relative, keyed by leaf id. */
  rects: Map<string, Rect>;
}

/**
 * Reads one slot's rect in dock-root pixels.
 *
 * @param element - The slot element.
 * @param root - The dock root's viewport rect.
 * @returns The slot's rect relative to the root.
 */
const readSlot = (element: HTMLElement, root: DOMRect): Rect => {
  const rect = element.getBoundingClientRect();
  return {
    top: rect.top - root.top,
    left: rect.left - root.left,
    width: rect.width,
    height: rect.height,
  };
};

/**
 * The box that just contains every rectangle given.
 *
 * @param rects - The rectangles to cover.
 * @returns Their union, or `null` when there are none.
 */
const boundsOf = (rects: readonly Rect[]): Rect | null => {
  if (rects.length === 0) return null;
  const left = Math.min(...rects.map((rect) => rect.left));
  const top = Math.min(...rects.map((rect) => rect.top));
  const right = Math.max(...rects.map((rect) => rect.left + rect.width));
  const bottom = Math.max(...rects.map((rect) => rect.top + rect.height));
  return { left, top, width: right - left, height: bottom - top };
};

/**
 * Rounds a CSS pixel onto a whole DEVICE pixel — the one place the ratio is read, so
 * every geometry writer in this file snaps against the same grid.
 *
 * @param value - A CSS-pixel length or offset.
 * @returns The same value on the device-pixel grid.
 */
const wholePixel = (value: number): number => {
  const ratio =
    typeof devicePixelRatio === "number" && devicePixelRatio > 0
      ? devicePixelRatio
      : 1;
  return Math.round(value * ratio) / ratio;
};

/**
 * Custom properties as a style object. They are not part of `CSSProperties`, so the cast
 * lives here once instead of at every call site.
 *
 * @param vars - Custom-property names and their values.
 * @returns The same object, typed as a style object.
 */
const withVars = (vars: Record<`--${string}`, string>): CSSProperties =>
  vars as CSSProperties;

/**
 * Places a measured rectangle on WHOLE DEVICE PIXELS.
 *
 * A pane's box is positioned from `getBoundingClientRect`, which answers in fractions, and
 * a box that lands on a fraction of a device pixel is rasterised with a half-covered
 * column at each edge. On an opaque surface that is invisible; over an iframe it is a grey
 * hairline down every side of the pane — measured at x=446.3125, w=956.171875, and gone
 * the moment the same iframe sits on whole pixels.
 *
 * EDGES ARE SNAPPED AND SIZES DERIVED FROM THEM, never the other way round: rounding a
 * width independently of a left leaves neighbouring panes a pixel apart or a pixel over
 * each other, which is the seam artefact this is meant to remove. The snap is done in
 * VIEWPORT space — the box's own offset is relative to the dock root, whose origin is
 * itself fractional — so what ends up whole is the number the rasteriser reads.
 *
 * It is applied only where geometry is WRITTEN, never to the measured map itself: the
 * measurement loop halts because it compares raw floats within an epsilon, and quantising
 * what it stores would make a value sitting near a boundary flip with the noise and the
 * loop never settle (see `measure`).
 *
 * @param rect - The measured rect, relative to the dock root.
 * @param origin - The dock root's own viewport origin.
 * @returns The same rect, its edges on whole device pixels.
 */
const snapRect = (rect: Rect, origin: { left: number; top: number }): Rect => {
  const left = wholePixel(rect.left + origin.left) - origin.left;
  const top = wholePixel(rect.top + origin.top) - origin.top;
  const right = wholePixel(rect.left + rect.width + origin.left) - origin.left;
  const bottom = wholePixel(rect.top + rect.height + origin.top) - origin.top;
  return { left, top, width: right - left, height: bottom - top };
};

/**
 * `useLayoutEffect` on the client, `useEffect` on the server — measurement must run
 * synchronously before paint in the browser (so panel boxes are positioned without a
 * flash), but `useLayoutEffect` warns under SSR (Next Pages Router).
 */
const useIsomorphicLayoutEffect =
  typeof window !== "undefined" ? useLayoutEffect : useEffect;

/**
 * A single pane's scrolling body. Owns its own scroll ref so the shared
 * {@link FloatingScrollbar} can decorate it, and keeps the carpet-effect fixed
 * width: while the box tweens its width on minify/restore the content never
 * re-wraps to intermediate widths — it is simply revealed/clipped.
 *
 * @param width Final measured content width (px) or undefined before measure.
 * @param children The pane content.
 * @returns The scrolling body element with an overlay scrollbar.
 */
const DockPanelBody = ({
  width,
  inert = false,
  blur = false,
  notice,
  children,
}: {
  width?: number;
  inert?: boolean;
  blur?: boolean;
  notice?: PaneVeilNotice;
  children: ReactNode;
}) => {
  const bodyRef = useRef<HTMLDivElement>(null);
  return (
    <div
      ref={bodyRef}
      className={
        inert
          ? `${chromeStyles.panelBody} ${chromeStyles._inert}`
          : chromeStyles.panelBody
      }
      style={width != null ? { width } : undefined}
    >
      {children}
      {/* THE CURTAIN IS THE BODY'S, NOT THE PANE'S. Laid inside this box it covers the
          content and leaves the header — drag, minify, pop out, close — reachable, which
          is what keeps a reader from being shut inside a pane they cannot put back. */}
      <PaneVeil active={blur} notice={notice} />
      <FloatingScrollbar scrollRef={bodyRef} />
    </div>
  );
};

/**
 * Props for {@link DockRoot}.
 */
export interface DockRootProps {
  /**
   * Panel ids that make up the layout SKELETON — the arrangement of areas the dock
   * keeps and persists (the "hanging protocol"). Stable across idle/active so a saved
   * arrangement and split sizes survive opening and closing cases; changes only when
   * the available set of panes changes.
   */
  layoutPanelIds: PanelId[];
  /**
   * The panels whose CONTENT is mounted right now — always a subset of
   * {@link DockRootProps.layoutPanelIds}. A skeleton leaf whose panel has no descriptor
   * renders as empty canvas (no box).
   */
  panels: DockPanelDescriptor[];
  /**
   * Every word the dock puts on screen. It resolves none of its own — see
   * {@link DockCopy}.
   */
  copy: DockCopy;
  /**
   * Optional hint centered over the empty-canvas region (the union of skeleton leaves
   * that currently have no content), e.g. "Select a case". Given as a function it is
   * handed the viewport rect of the HEADER of the pane named by
   * {@link DockRootProps.target} — the dock is the only thing that knows where a pane is;
   * what the hint does with that, or whether it asks at all, is the hint's own business.
   */
  idleHint?: ReactNode | ((target: Rect | null) => ReactNode);
  /**
   * Which pane the idle hint may point at. Its header's rect reaches the hint, and
   * `null` does whenever that pane is not on screen — minified to a rail, popped out,
   * or not mounted at all.
   */
  target?: PanelId;
  /**
   * Per-user persistence key (see `buildDockLayoutStorageKey`). The dock does not read or
   * write it — it is the IDENTITY of the arrangement it is currently seeded from, so a
   * change of reader re-seeds exactly once.
   */
  storageKey: string;
  /**
   * The arrangement to seed from — whatever the host has saved for this reader — or
   * `null` for one with none. Read once per {@link DockRootProps.storageKey}, and only
   * while {@link DockRootProps.hydrated} says it is the answer for that key.
   */
  layout?: DockState | null;
  /**
   * Whether {@link DockRootProps.layout} is the settled answer for the current
   * {@link DockRootProps.storageKey}. Until it is, the dock shows the defaults and
   * announces nothing, so a saved arrangement can never be written over by the layout
   * standing in for it.
   */
  hydrated?: boolean;
  /**
   * The fresh-reader arrangement, and the one "reset to defaults" returns to. The dock
   * ships none of its own: which panes an untouched workstation opens with is the host's
   * business, and the dock reconciles whatever it is handed against the panes present.
   */
  defaults: DockNode;
  /**
   * Where a pane that is not yet in the tree should land. The dock knows no pane by
   * name, so a product rule ("this one far left, that one under its neighbour") is the
   * host's to state. Omitted, an entering pane is appended at the right end.
   */
  place?: DockPlace;
  /**
   * Bumped by the host to put the defaults back in place. Only a CHANGE resets, so the
   * value itself means nothing and the first one never fires.
   */
  reset?: number;
  /**
   * The engine's behaviour knobs — the floor a pane may be shrunk to, the anti-flap
   * margin, the outer-edge band, the double-press window and the announcement
   * debounce. The host authors them; omitted, the engine runs on {@link DOCK_TUNING}.
   */
  tuning?: DockTuning;
  /**
   * Announces every settled arrangement — immediately for the first, then on a debounce
   * — together with what produced it ({@link DockSource}). What the host does with each
   * (persist a `user` one, attach either to an error report) is its own business; the
   * dock keeps the live layout in its own state and writes nothing.
   *
   * A pending announcement is FLUSHED when {@link DockRootProps.storageKey} changes, so
   * a gesture made in the moment before a mode switch reaches the host under the key it
   * belongs to rather than being dropped with the timer.
   */
  onLayout?: (layout: DockState, source: DockSource, urgent?: boolean) => void;
  /** Called once, when the first seeded and measured arrangement is shown. */
  onReveal?: () => void;
  /**
   * A one-off order of the host (a rail button, a keyboard or spoken command): fold, unfold,
   * move, swap, resize, maximize or restore every pane. Acted on once per new
   * {@link DockCommand.nonce}, exactly as the reader's own gesture.
   */
  command?: DockCommand | null;
  /**
   * Every change of which panes are minified right now, folds held by the host included, so the
   * host can say "collapsed" beside a pane without waiting for the debounced announcement.
   */
  onFold?: (folded: PanelId[]) => void;
  /** A press anywhere in a pane (header or body): the host moves the keyboard focus to it. */
  onPanePress?: (panelId: PanelId) => void;
  /**
   * Any value whose change announces that the dock is about to be resized by an explicit move
   * of the host (its side bar opening or closing): the relayout that follows glides every pane
   * from where it stood to its new place instead of jumping there. Unchanged, a resize relayouts
   * in place.
   */
  moveKey?: unknown;
}

/**
 * The workstation dock root.
 *
 * Owns the layout state (seeded synchronously with the default layout so the first
 * paint — and any embedded iframe — is immediate, then replaced by the persisted
 * layout once IndexedDB resolves), the measured leaf rectangles, and the drag session.
 * The layout SKELETON is driven by {@link DockRootProps.layoutPanelIds}, while only
 * {@link DockRootProps.panels} are mounted as content. Also renders the in-place rails
 * for collapsed panes, the drag shield and drop-zone overlay while dragging, and resets
 * its layout in place when the `shell` reset nonce changes.
 *
 * @param props - {@link DockRootProps}.
 * @returns The full dock root element filling its parent.
 */
export const DockRoot = ({
  layoutPanelIds,
  panels,
  copy,
  idleHint,
  target,
  storageKey,
  layout: savedLayout = null,
  hydrated = false,
  defaults,
  place,
  reset = 0,
  onLayout,
  onReveal,
  command = null,
  onFold,
  onPanePress,
  moveKey,
  tuning = DOCK_TUNING,
}: DockRootProps) => {
  const layoutKey = layoutPanelIds.join("|");
  /** Latest skeleton panel ids for async callbacks that must not read stale state. */
  const layoutPanelIdsRef = useRef(layoutPanelIds);
  layoutPanelIdsRef.current = layoutPanelIds;
  const panelById = useMemo(
    () => new Map(panels.map((panel) => [panel.id, panel])),
    [panels],
  );
  /**
   * The panes carrying a note right now, as one stable key so the delay below can tell a
   * genuinely new note from a re-render.
   */
  const notedPanelKey = panels
    .filter(({ note }) => note)
    .map(({ id }) => id)
    .sort()
    .join("|");
  /** The same key, once its notes have stood long enough to be shown. */
  const [ripeNotedPanelKey, setRipeNotedPanelKey] = useState("");
  // A NOTE ARRIVES AFTER THE FAILURE HAS BEEN READ, NOT WITH IT. The pane's body states
  // what went wrong the moment it happens; an arrow and a revealed control row appearing
  // in the same frame is a second thing to look at before the first has been taken in, and
  // on a pane that reloads quickly it would flash up and go again. It waits, and it leaves
  // AT ONCE when the pane recovers — a note pointing at a control nobody needs any more is
  // worse than a late one.
  useEffect(() => {
    if (!notedPanelKey) {
      setRipeNotedPanelKey("");
      return;
    }
    const revealTimeout = setTimeout(
      () => setRipeNotedPanelKey(notedPanelKey),
      tuning.noteDelay,
    );
    return () => clearTimeout(revealTimeout);
  }, [notedPanelKey, tuning.noteDelay]);
  /**
   * Panes whose note has already done its work — the reader reached for a control in that
   * pane's header, so the arrow pointing them at it is spent. Retired for the rest of the
   * session rather than until the next failure: an arrow that comes back after the reader
   * has pressed reload is telling them to do what they have just done.
   */
  const [promptedPanelIds, setPromptedPanelIds] = useState<Set<string>>(
    () => new Set(),
  );
  /** Which panes may draw their note this frame. */
  const shownNotePanelIds = useMemo(
    () =>
      new Set(
        (ripeNotedPanelKey ? ripeNotedPanelKey.split("|") : []).filter(
          (panelId) => !promptedPanelIds.has(panelId),
        ),
      ),
    [ripeNotedPanelKey, promptedPanelIds],
  );
  /**
   * The defaults, reconciled against the panes actually present, so absent panes drop out
   * and any unexpected present one is homed sensibly. Held in a ref as well, for the
   * seeding and reset paths that must read the current answer rather than a captured one.
   */
  const defaultsRef = useRef(defaults);
  defaultsRef.current = defaults;
  /** Latest host placement rule, for the same async paths. */
  const placeRef = useRef(place);
  placeRef.current = place;
  /**
   * Panes away right now, for the seeding paths: a tree put in place from storage or the defaults
   * minifies them too, since the away edge below may have acted on the tree being replaced.
   */
  const awayIdsRef = useRef<PanelId[]>([]);
  awayIdsRef.current = panels
    .filter((panel) => panel.away || panel.folded)
    .map((panel) => panel.id);
  /**
   * Panes minified BECAUSE they went away, not by the reader. That fold is shown and never saved:
   * the announced tree has them open. A pane going away and the mode switching arrive in either
   * order, and a fold that reached storage landed in the other mode's saved tree for good (the
   * finalizing viewer stayed a rail after it came back, 2026-09-30).
   */
  const foldedByAwayRef = useRef<Set<PanelId>>(new Set());
  const [state, setState] = useState<DockState>(() => ({
    root: reconcileLayout(defaults, layoutPanelIds, defaults, place).root,
  }));
  /** The tree as last rendered, for the away edge that decides before it updates. */
  const stateRootRef = useRef<DockNode>(state.root);
  stateRootRef.current = state.root;
  /**
   * The whole arrangement for this key, panes absent right now included: an absent pane comes back
   * from it as it was, and every announcement carries it, so its size, place and fold are kept.
   */
  const memoryRef = useRef<DockNode>(defaults);
  const [rects, setRects] = useState<Map<string, Rect>>(new Map());
  /**
   * The dock root's own viewport origin, republished with every measurement so a pane's
   * rect can be handed out in the space a consumer's own `getBoundingClientRect` reads.
   */
  const [origin, setOrigin] = useState({ left: 0, top: 0 });
  /**
   * Storage key whose persisted layout has been seeded into `state`, or `null`
   * before the first seed. Guards persistence: the dock announces/persists only
   * once it has seeded from the snapshot loaded for its CURRENT `storageKey`, so a
   * pre-seed default layout can never be written over a user's saved arrangement
   * (nor persisted under a key still awaiting its own hydration).
   */
  const [hydratedForKey, setHydratedForKey] = useState<string | null>(null);
  /**
   * What produced the arrangement waiting to be announced.
   *
   * Only a gesture raises it to `"user"`, and only the announcement lowers it again —
   * so the floor pass that follows a resize, or a skeleton reconcile that lands on top
   * of a drop, cannot downgrade the reader's own change to a seed on its way out.
   */
  const sourceRef = useRef<DockSource>("seed");
  /**
   * Enables the minify/restore/resize motion — turned on one frame AFTER mount so the
   * initial layout snaps into place without a transition; every subsequent
   * collapse/restore then animates.
   */
  const [animate, setAnimate] = useState(false);
  /**
   * True for the whole length of a divider drag. Suppresses the box transitions so a
   * resize tracks the pointer 1:1, and — through the ref beside it — holds off the
   * observer-driven measurement, because the gesture is writing the geometry itself.
   */
  const [isResizing, setIsResizing] = useState(false);
  const resizingRef = useRef(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const { moving, startMove } = useMoveWindow(rootRef);
  /** Each pane's last measured rect, so a pane that closes fades out where it stood. */
  const lastRectsRef = useRef<Map<string, Rect>>(new Map());
  /** Live leaf-slot elements keyed by leaf id, for measurement + observation. */
  const slotElementsRef = useRef<Map<string, HTMLDivElement>>(new Map());
  /**
   * The mounted pane boxes, keyed by panel id. THE DRAG MOVES THE PANE ITSELF: the box
   * under the cursor is the one that was picked up, not a copy of it, so what the reader
   * drags is the pane they can see. It is moved by writing `transform` straight onto the
   * element — never through React state — because the content layer is memoized away from
   * the drag on purpose: a state-driven move would reconcile it, and with it the mounted
   * iframe, on every pointer move.
   */
  const panelElementsRef = useRef<Map<string, HTMLDivElement>>(new Map());
  /**
   * The element holding the idle hint, so the geometry writer below can move it on the
   * same clock as the panes. It is positioned over the union of the leaves standing
   * empty, and that union changes with every seam frame.
   */
  const idleRegionRef = useRef<HTMLDivElement>(null);
  /**
   * The leaves standing empty right now — those whose panels have no mounted descriptor.
   * Kept outside React beside {@link leafPanelRef} and for the same reason: the writer
   * runs between renders.
   */
  const emptyLeafIdsRef = useRef<Set<string>>(new Set());
  /**
   * Each pane's own smallest width and height in px, as its descriptor declares them. Held
   * in refs because the floor rule below is read inside `setState` updaters and inside the
   * seam gesture, neither of which may capture a render's copy.
   */
  const minWidthRef = useRef<Map<PanelId, number>>(new Map());
  minWidthRef.current = new Map(
    panels
      .filter(({ min }) => typeof min === "number" && min > 0)
      .map(({ id, min }) => [id, min as number]),
  );
  const minHeightRef = useRef<Map<PanelId, number>>(new Map());
  minHeightRef.current = new Map(
    panels
      .filter(({ minHeight }) => typeof minHeight === "number" && minHeight > 0)
      .map(({ id, minHeight }) => [id, minHeight as number]),
  );
  /**
   * The pixel length of a split along its own axis, taken from the leaves measured
   * inside it — the denominator that turns a pane's declared width into a share of the
   * split it sits in.
   *
   * @param split - The split to measure.
   * @returns Its length in px, the dock's own along that axis while any leaf in it is not
   *   measured yet (after a load, or a tree built by a drop that has not been laid out), and
   *   `0` when even that is unavailable.
   */
  const splitLength = useCallback((split: DockSplit): number => {
    const across = split.direction === "row";
    const leaves = collectLeaves(split);
    const measured = leaves
      .map((leaf) => rectsRef.current.get(leaf.id))
      .filter((rect): rect is Rect => !!rect);
    // ONLY A FULLY MEASURED SPLIT IS MEASURED BY ITS LEAVES. Right after a load or a drop some
    // leaves have no rect yet; spanning the measured ones alone would give a length a fraction of
    // the real one, a pane's declared minimum would become nearly the whole split, and that pane
    // would take the row — then the gesture that followed would save it. Until every leaf is measured, the dock's own
    // length stands in: an upper bound, so a minimum can only come out smaller, never larger.
    if (measured.length > 0 && measured.length === leaves.length) {
      const start = Math.min(
        ...measured.map((rect) => (across ? rect.left : rect.top)),
      );
      const end = Math.max(
        ...measured.map((rect) =>
          across ? rect.left + rect.width : rect.top + rect.height,
        ),
      );
      if (end > start) return end - start;
    }
    const root = rootRef.current?.getBoundingClientRect();
    if (!root) return 0;
    return across ? root.width : root.height;
  }, []);
  /**
   * The floor each child of a split may be shrunk to: the engine's own `floor`, raised
   * for a child holding a pane that declares a larger minimum of its own: its width in a
   * ROW split, its height in a COLUMN split. The px are converted against the split's
   * measured length here, at the boundary, so the pure model never learns what a pixel is.
   */
  const floorRule = useCallback(
    (split: DockSplit): number[] => {
      const minimums =
        split.direction === "row" ? minWidthRef.current : minHeightRef.current;
      if (minimums.size === 0) return split.children.map(() => tuning.floor);
      const length = splitLength(split);
      // A FOLDED CHILD KEEPS ITS SHARE BUT DRAWS AS A RAIL; the share is spread over the open
      // children. So a pane's px minimum, as a share, is scaled by what the open children hold
      // together — without it a folded worklist's share inflated every minimum beside it, and the
      // pane with one took the row on the next pass.
      const declared = split.children.map((child) => child.size);
      const remainder = Math.max(
        0,
        1 - declared.reduce<number>((sum, size) => sum + (size ?? 0), 0),
      );
      const unsized = declared.filter((size) => size === undefined).length;
      const shares = declared.map(
        (size) => size ?? remainder / Math.max(1, unsized),
      );
      const openShare = split.children.reduce(
        (sum, child, index) =>
          sum + (child.kind === "leaf" && child.collapsed ? 0 : shares[index]),
        0,
      );
      const scale = openShare > 0 ? openShare : 1;
      return split.children.map((child) => {
        const widest = Math.max(
          0,
          ...collectLeaves(child).flatMap((leaf) =>
            leaf.panels.map((panelId) => minimums.get(panelId) ?? 0),
          ),
        );
        if (widest <= 0 || length <= 0) return tuning.floor;
        return Math.max(tuning.floor, (widest / length) * scale);
      });
    },
    [tuning.floor, splitLength],
  );
  /**
   * The same rule reached from the imperative paths — the `setState` updaters and the
   * seam gesture — which must read the current one rather than a render's copy.
   */
  const floorRuleRef = useRef(floorRule);
  floorRuleRef.current = floorRule;
  /** The outer-edge share for drops resolved in callbacks that must not read a stale prop. */
  const outerEdgeShareRef = useRef(tuning.outerEdgeShare);
  outerEdgeShareRef.current = tuning.outerEdgeShare;
  /**
   * Where a seam pulls lightly when the hand comes within `tuning.snap` px — it never locks: the
   * split's set shares (quarters, thirds, half), the equal division of the split among its
   * panes (each seam at k/N, so three panes line up in thirds), and, for the two panes
   * beside the seam, each one's default share (its leaf's share in the defaults tree) and its
   * floor. Positions are fractions of the split, measured from its start.
   */
  const snapRule = useMemo(
    () => ({
      distance: tuning.snap,
      flash: tuning.snapFlash,
      targets: (split: DockSplit, boundaryIndex: number, sizes: number[]) => {
        const floors = floorRuleRef.current(split);
        const startOf = (index: number) =>
          sizes.slice(0, index).reduce((sum, size) => sum + size, 0);
        const defaultShare = (child: DockNode | undefined) => {
          const panelId =
            child?.kind === "leaf" ? child.activePanel : undefined;
          const leaf = panelId
            ? findLeafContaining(defaultsRef.current, panelId)
            : null;
          return leaf?.size;
        };
        const before = split.children[boundaryIndex - 1];
        const after = split.children[boundaryIndex];
        const beforeStart = startOf(boundaryIndex - 1);
        const afterEnd = startOf(boundaryIndex + 1);
        const equalShares = Array.from(
          { length: sizes.length - 1 },
          (_, seamIndex) => (seamIndex + 1) / sizes.length,
        );
        const targets = [...tuning.snapShares, ...equalShares];
        const beforeDefault = defaultShare(before);
        const afterDefault = defaultShare(after);
        if (beforeDefault !== undefined)
          targets.push(beforeStart + beforeDefault);
        if (afterDefault !== undefined) targets.push(afterEnd - afterDefault);
        targets.push(beforeStart + (floors[boundaryIndex - 1] ?? 0));
        targets.push(afterEnd - (floors[boundaryIndex] ?? 0));
        return targets;
      },
    }),
    [tuning.snap, tuning.snapShares, tuning.snapFlash],
  );
  /**
   * The pane in the reader's hand, mirrored outside React, and the size it was picked up
   * at. THE CARRY IS NOT A CLASS THE DRAG CAN ADD: React owns `className` on these boxes,
   * so any render during the gesture — and a hop is one — would write the class list back
   * without it, after which nothing recognised the carried pane and its `transform` stayed
   * on the box for good.
   */
  const carriedRef = useRef<PanelId | null>(null);
  /**
   * WHERE THE HAND SITS INSIDE THE PANE, as a fraction of its width and height, taken once
   * when the pane was picked up — together with the size it had then. Both are properties
   * of the GRIP, not of the box: the box's slot moves under it as the layout hops, and
   * recomputing the fraction against whatever slot the pane currently owns threw the grip
   * out from under the cursor.
   */
  const grabRef = useRef<{
    ratio: { x: number; y: number };
    width: number;
    height: number;
  } | null>(null);
  /** The latest pointer, and the frame that will consume it. One pass per frame. */
  const dragPointRef = useRef<{ x: number; y: number } | null>(null);
  const dragFrameRef = useRef<number | null>(null);
  const resizeObserverRef = useRef<ResizeObserver | null>(null);
  const measureFrameRef = useRef<number | null>(null);
  /** Whether a hop's arrangement is the thing on screen right now. Read by `measure`. */
  const hoppingRef = useRef(false);
  /** Whether a pane is in the reader's hand right now. Read by `measure`. */
  const draggingRef = useRef(false);
  /**
   * The last measurement of the LIVE tree, kept beside `rects` so a hop's geometry can
   * pass through `measure` without disturbing the map React is holding — and so the
   * measurement taken when a gesture ends is recognised as the one already in state,
   * which is what keeps the content layer from re-rendering as it goes.
   */
  const liveRectsRef = useRef<Map<string, Rect>>(new Map());
  /**
   * The geometry of the HOP while one stands, `null` otherwise.
   *
   * A HOP MOVES BOXES, NOT THE REACT TREE. The pane bodies — a viewer's iframe among them
   * — are positioned from `rects`, which follows the LIVE layout only, so hopping never
   * reconciles them. What a hop does change is drawn from here: the skeleton's own slots,
   * the hole the pane is aimed at, and the rails. The boxes themselves are written
   * straight to the elements by `syncBoxes`, on the same clock the neighbours reflow.
   */
  const [hopRects, setHopRects] = useState<Map<string, Rect> | null>(null);
  /**
   * The same geometry outside React, so the release can PROMOTE it. A drop that keeps a
   * hop's promise commits the hopped tree, whose rectangles are already measured
   * and already on screen — handing them to `rects` in the same batch means the content
   * layer's first render of the committed tree finds every leaf it asks for.
   */
  const hopRectsRef = useRef<Map<string, Rect> | null>(null);
  /**
   * `syncBoxes` reached from `measure`, which is declared above it. A ref rather than a
   * reordering because the two are mutually dependent: the measurement decides when the
   * boxes are written by hand, and the writer reads the slots the measurement registers.
   */
  const syncBoxesRef = useRef<(measured?: MeasuredSlots) => void>(
    () => undefined,
  );
  /**
   * The `--paneHead` value last written to the root, so the pass writes it only when it
   * has actually changed. The property invalidates style for the whole dock subtree, and
   * an unconditional write turned every measurement into a second forced layout.
   */
  const paneHeadRef = useRef<number | null>(null);
  /**
   * The dock's own measured width at the last floor pass, so the pass below runs when the
   * window has actually changed size and not on every measurement.
   */
  const flooredWidthRef = useRef<number | null>(null);
  /**
   * The floor pass reached from `measure`, which is declared above the model ref it
   * reads. Same arrangement, and for the same reason, as {@link syncBoxesRef}.
   */
  const applyFloorsRef = useRef<() => void>(() => undefined);

  /** Reads every registered leaf slot's rectangle relative to the dock root. */
  const measure = useCallback(() => {
    const root = rootRef.current;
    if (!root) return;
    const rootRect = root.getBoundingClientRect();
    setOrigin((previous) =>
      previous.left === rootRect.left && previous.top === rootRect.top
        ? previous
        : { left: rootRect.left, top: rootRect.top },
    );
    const next = new Map<string, Rect>();
    slotElementsRef.current.forEach((element, leafId) => {
      if (!element.isConnected) return;
      const rect = element.getBoundingClientRect();
      // Keep the RAW sub-pixel floats (do NOT round). `getBoundingClientRect` returns
      // fractional values that jitter in their last bits between calls even for a
      // static layout, and a flex seam can sit near an `N.5` boundary — so rounding
      // makes it flip between `N` and `N+1` as the noise changes sign, which the
      // equality gate would see as a change on every pass → the measure→setRects loop
      // never converges ("Maximum update depth exceeded"). `areRectMapsEqual` compares
      // the raw floats within a sub-half-pixel epsilon instead, so once the layout has
      // settled every measurement is within epsilon of the committed one and the loop
      // halts. Sub-pixel content-box positioning is fine (browsers render it cleanly).
      next.set(leafId, {
        top: rect.top - rootRect.top,
        left: rect.left - rootRect.left,
        width: rect.width,
        height: rect.height,
      });
    });
    if (hoppingRef.current) {
      // A PREVIEW NEVER REACHES THE CONTENT LAYER. Its rectangles go to the marks and the
      // rails, and the pane boxes are written straight to the elements — so the pane
      // bodies keep the React geometry of the live layout and are not reconciled while
      // the reader is still holding the pane. `rectsRef` follows what is ON SCREEN,
      // because the carry reads it to find the box the dragged pane came out of.
      // Settled against the ref rather than inside an updater: a `useState` updater is
      // replayable and must stay pure, so the mirror is written here — see `dragStateRef`
      // in `useDockDrag` for what a side effect inside one costs.
      const settled =
        hopRectsRef.current && areRectMapsEqual(hopRectsRef.current, next)
          ? hopRectsRef.current
          : next;
      hopRectsRef.current = settled;
      rectsRef.current = settled;
      setHopRects(settled);
    } else {
      // Settled against the last LIVE measurement, not against whatever is in `rectsRef`:
      // after a hop that ref holds the hop's geometry, and comparing with it would
      // report a change where there is none and re-render the content layer for nothing.
      const settled = areRectMapsEqual(liveRectsRef.current, next)
        ? liveRectsRef.current
        : next;
      liveRectsRef.current = settled;
      rectsRef.current = settled;
      hopRectsRef.current = null;
      setRects(settled);
      setHopRects(null);
    }
    // A PANE'S CHROME SITS ON WHOLE DEVICE PIXELS SO ITS CONTENT DOES TOO. The header's
    // height comes from a rem token and lands on a fraction, which puts the top of every
    // pane body on a fraction as well — invisible on a surface that paints its own
    // background, a grey half-covered row on one that does not. One header is measured and
    // the whole-pixel answer published for all of them. Idempotent by construction: the
    // second reading is already whole, so rounding it changes nothing and this settles.
    const head = panelElementsRef.current.values().next()
      .value?.firstElementChild;
    if (head instanceof HTMLElement) {
      const height = wholePixel(head.getBoundingClientRect().height);
      // WRITTEN ONLY WHEN IT MOVED. A custom property on the root invalidates style for
      // every pane under it, so writing the same number again costs a full layout that
      // the next read then has to force — which is exactly what made this pass cost two.
      if (height > 0 && height !== paneHeadRef.current) {
        paneHeadRef.current = height;
        root.style.setProperty("--paneHead", `${height}px`);
      }
    }
    // THE DOM IS PUT RIGHT ON EVERY MEASUREMENT, whichever branch ran, and LAST — every
    // read above is served by the layout that is already computed, so the writes it makes
    // cost one reflow rather than one per reader after it.
    //
    // Why it is needed at all: a hop, a seam drag and a carry all write box geometry by
    // hand, and React re-writes a box only when ITS OWN value changed — so a gesture that
    // ends where it began (Escape, a cancel, a hop home) leaves React with
    // nothing to correct and the boxes standing wherever the gesture left them. This is
    // the correction, and it is idempotent: it writes the same numbers React would.
    syncBoxesRef.current({ root: rootRect, rects: next });
    // A DECLARED MINIMUM IS A WIDTH, SO A NARROWER WINDOW BREAKS IT WITHOUT TOUCHING THE
    // TREE. Every other path that can push a pane under its minimum — a seam, a drop, a
    // reconcile — runs the floor pass itself, but a bare window resize changes no node at
    // all: the shares stay what they were and the same shares over a shorter split are
    // fewer pixels, so the worklist rendered under its declared minimum with nothing to
    // catch it. The pass runs HERE, where the new length is already measured, and only
    // when the dock's own width moved — the floors are shares of a length, so nothing
    // about them can change while the length has not. Widening cannot trigger a change:
    // the floor pass only ever RAISES a share below its floor.
    if (
      !hoppingRef.current &&
      !draggingRef.current &&
      rootRect.width !== flooredWidthRef.current
    ) {
      flooredWidthRef.current = rootRect.width;
      applyFloorsRef.current();
    }
  }, []);
  /** Coalesces measurement into one `requestAnimationFrame` per burst. */
  const scheduleMeasure = useCallback(() => {
    // A SEAM DRAG MEASURES ITSELF. Every frame of one resizes four slots, so the observer
    // watching them would answer with a measurement, a state write and two renders of the
    // whole dock per frame — on top of the geometry the gesture has already written by
    // hand. It is silenced for the length of the gesture and measures once at its end.
    if (resizingRef.current) return;
    if (typeof requestAnimationFrame === "undefined") {
      measure();
      return;
    }
    if (measureFrameRef.current !== null) return;
    measureFrameRef.current = requestAnimationFrame(() => {
      measureFrameRef.current = null;
      measure();
    });
  }, [measure]);
  /**
   * The panel each leaf currently holds, kept outside React so the imperative passes
   * below can go from a measured slot to the box that must cover it without a render.
   */
  const leafPanelRef = useRef<Map<string, PanelId>>(new Map());
  /** Each collapsed leaf's rail element, so the imperative pass below moves it with the boxes. */
  const railElementsRef = useRef<Map<string, HTMLDivElement>>(new Map());
  /**
   * Puts every pane box back over its slot, reading the slots and writing the boxes
   * directly — no state, no render. This is how a seam drag moves the panes: the gesture
   * rewrites the skeleton's flex cells by hand, then calls this, so a frame costs one
   * layout pass instead of two reconciliations of the entire dock.
   */
  const syncBoxes = useCallback((measured?: MeasuredSlots) => {
    const root = rootRef.current;
    if (!root) return;
    const rootRect = measured?.root ?? root.getBoundingClientRect();
    // EVERY SLOT IS READ BEFORE ANY BOX IS WRITTEN. Interleaved, each write invalidated
    // the layout the next read needed, so a pass over six panes cost six forced reflows —
    // charged on every frame of a seam drag and on every measurement.
    //
    // AND WHEN THE CALLER HAS ALREADY READ THEM, NOTHING IS READ AT ALL. `measure` reads
    // the root and every slot a few lines earlier and hands them over; re-reading here
    // forced a second full layout for numbers that were already in hand.
    const moves: { box: HTMLDivElement; rect: Rect }[] = [];
    const rails: { rail: HTMLDivElement; rect: Rect }[] = [];
    // THE IDLE HINT IS A BOX LIKE ANY OTHER and is written on the same pass. It covers
    // the union of the leaves standing empty, so a seam drag moves its edge exactly as it
    // moves the panes' — before this it was positioned from React state alone, which a
    // seam gesture never writes, and the welcome content sat over the worklist for the
    // whole drag and jumped into place on release.
    const idle = idleRegionRef.current;
    const empties: Rect[] = [];
    slotElementsRef.current.forEach((element, leafId) => {
      if (!element.isConnected) return;
      const panelId = leafPanelRef.current.get(leafId);
      const box = panelId ? panelElementsRef.current.get(panelId) : undefined;
      const isEmpty = !!idle && emptyLeafIdsRef.current.has(leafId);
      // A RAIL IS A BOX TOO: a seam drag moves its slot, and a rail positioned from React
      // state alone would stand where the drag began until the release.
      const rail = railElementsRef.current.get(leafId);
      // THE PANE IN THE HAND IS THE CARRY'S. It rides the cursor at the size it was
      // picked up, so the writer would fight it for both the offset and the size; the
      // carry writes that one box, this writes every other, and neither touches the
      // other's. The slot it would occupy is left standing open — that hole is what the
      // reader is aiming.
      const moving = !!box && panelId !== carriedRef.current;
      if (!moving && !isEmpty && !rail) return;
      const taken = measured?.rects.get(leafId);
      if (measured && !taken) return;
      const rect = taken ?? readSlot(element, rootRect);
      if (isEmpty) empties.push(rect);
      if (rail) rails.push({ rail, rect: snapRect(rect, rootRect) });
      // The same snap React writes from — edges first, sizes derived. See `snapRect`.
      if (moving && box) moves.push({ box, rect: snapRect(rect, rootRect) });
    });
    const region = idle ? boundsOf(empties) : null;
    if (idle && region) {
      const snapped = snapRect(region, rootRect);
      idle.style.top = `${snapped.top}px`;
      idle.style.left = `${snapped.left}px`;
      idle.style.width = `${snapped.width}px`;
      idle.style.height = `${snapped.height}px`;
    }
    rails.forEach(({ rail, rect }) => {
      rail.style.top = `${rect.top}px`;
      rail.style.left = `${rect.left}px`;
      rail.style.width = `${rect.width}px`;
      rail.style.height = `${rect.height}px`;
    });
    moves.forEach(({ box, rect }) => {
      box.style.top = `${rect.top}px`;
      box.style.left = `${rect.left}px`;
      box.style.width = `${rect.width}px`;
      box.style.height = `${rect.height}px`;
      // The body's width is written too, and for the same reason React writes it: the
      // pane's content must not re-wrap to intermediate widths. The box holds the header
      // first and the body second (see the content layer below).
      const body = box.children[1];
      if (body instanceof HTMLElement) body.style.width = `${rect.width}px`;
    });
  }, []);
  syncBoxesRef.current = syncBoxes;
  /** Raised for the length of a divider drag, lowered when it ends. */
  const handleResizeLive = useCallback(
    (live: boolean) => {
      resizingRef.current = live;
      setIsResizing(live);
      if (!live) scheduleMeasure();
    },
    [scheduleMeasure],
  );
  /** Registers/unregisters a leaf slot element and (re)observes it for resize. */
  const registerSlot = useCallback(
    (leafId: string, element: HTMLDivElement | null) => {
      const elements = slotElementsRef.current;
      const previous = elements.get(leafId);
      const observer = resizeObserverRef.current;
      if (previous && previous !== element) observer?.unobserve(previous);
      if (element) {
        elements.set(leafId, element);
        observer?.observe(element);
      } else elements.delete(leafId);
      slotsChangedRef.current = true;
      scheduleMeasure();
    },
    [scheduleMeasure],
  );
  /** Raised when a slot came or went in this commit; the layout effect below measures once. */
  const slotsChangedRef = useRef(false);
  /** The boxes and rails on screen after the last commit (see the effect after the move). */
  const shownRef = useRef<Set<HTMLElement>>(new Set());
  /** The tree the boxes were last measured against, so a new one is measured at once. */
  const measuredRootRef = useRef(state.root);
  // A CHANGED TREE OR SET OF SLOTS IS MEASURED IN THE SAME COMMIT, not a frame later. Closing
  // a case reshapes the tree inside a view transition that snapshots the page as soon as the
  // commit is done; left to the ResizeObserver, which reports only in the next rendering step,
  // the worklist's box was captured at its old 440 px and then grew to 1003 px on screen after
  // the dissolve. Refs attach before layout effects run, so every slot is in place.
  useIsomorphicLayoutEffect(() => {
    const isTreeChanged = measuredRootRef.current !== state.root;
    if (!slotsChangedRef.current && !isTreeChanged) return;
    slotsChangedRef.current = false;
    measuredRootRef.current = state.root;
    if (resizingRef.current) return;
    // A new arrangement is a move: the boxes tween to the rects measured below.
    if (isTreeChanged) startMove();
    if (measureFrameRef.current !== null) {
      cancelAnimationFrame(measureFrameRef.current);
      measureFrameRef.current = null;
    }
    // A NEW ARRANGEMENT IS GLIDED, AS ONE. `measure` writes every box over its new slot right
    // here, before the move window's class reaches the page, so no CSS transition would see the
    // change and the neighbours of a pane that closed or folded jumped. Each box and rail on
    // screen is read before the write and glided from that rect to its new one, every edge on
    // one clock, the way a host move is.
    const root = rootRef.current;
    const glided =
      isTreeChanged && animate && root
        ? [
            ...panelElementsRef.current.values(),
            ...railElementsRef.current.values(),
          ].filter(
            (element) => element.isConnected && shownRef.current.has(element),
          )
        : [];
    const rootRect = root?.getBoundingClientRect();
    const place = (element: HTMLElement) => {
      const rect = element.getBoundingClientRect();
      return {
        top: rect.top - (rootRect?.top ?? 0),
        left: rect.left - (rootRect?.left ?? 0),
        width: rect.width,
        height: rect.height,
      };
    };
    const before = glided.map(place);
    measure();
    if (root && glided.length)
      void glide(
        glided.map((element, index) => ({
          element,
          from: before[index],
          to: place(element),
        })),
        root,
      );
  });

  // What stood on screen after the last commit: the boxes and rails a new arrangement glides
  // from (one that was hidden has no rect worth leaving from).
  useIsomorphicLayoutEffect(() => {
    shownRef.current = new Set(
      [
        ...panelElementsRef.current.values(),
        ...railElementsRef.current.values(),
      ].filter((element) => element.style.visibility !== "hidden"),
    );
  });

  /** The host's move announcement the boxes were last placed under. */
  const moveKeyRef = useRef(moveKey);
  /** Raised while a host move glides the boxes: the root stops clipping them. */
  const [isGliding, setIsGliding] = useState(false);
  // A HOST MOVE IS GLIDED, ALL OF IT AT ONCE. The side bar has already changed width in this
  // commit and the root stands at its new place, while every box still holds the offsets it was
  // written with against the old origin: that gives each box's old rect. The boxes are then
  // written over their new slots in the same frame and each one is animated from the old rect
  // to the new as one rect, on one clock, so no edge trails another and none overshoots.
  useIsomorphicLayoutEffect(() => {
    if (Object.is(moveKeyRef.current, moveKey)) return;
    moveKeyRef.current = moveKey;
    const root = rootRef.current;
    if (!root || !animate || resizingRef.current) return;
    const rootRect = root.getBoundingClientRect();
    const shift = {
      left: origin.left - rootRect.left,
      top: origin.top - rootRect.top,
    };
    const elements = [
      ...panelElementsRef.current.values(),
      ...railElementsRef.current.values(),
      ...(idleRegionRef.current ? [idleRegionRef.current] : []),
    ].filter((element) => element.isConnected);
    const place = (element: HTMLElement) => {
      const rect = element.getBoundingClientRect();
      return {
        top: rect.top - rootRect.top,
        left: rect.left - rootRect.left,
        width: rect.width,
        height: rect.height,
      };
    };
    const before = elements.map((element) => {
      const rect = place(element);
      return {
        ...rect,
        top: rect.top + shift.top,
        left: rect.left + shift.left,
      };
    });
    syncBoxesRef.current();
    setIsGliding(true);
    void glide(
      elements.map((element, index) => ({
        element,
        from: before[index],
        to: place(element),
      })),
      root,
    ).then(() => setIsGliding(false));
  });

  useEffect(() => {
    if (typeof ResizeObserver === "undefined") return;
    // A RESIZED DOCK MOVES ITS BOXES IN THE SAME FRAME. The observer answers after layout and
    // before paint, so the boxes are put over their slots right here (no render) and every
    // edge lands together; the state follows on the next frame. Left to that frame alone, a
    // box moved with the dock first and took its new width one frame later.
    const observer = new ResizeObserver(() => {
      if (!resizingRef.current) syncBoxesRef.current();
      scheduleMeasure();
    });
    resizeObserverRef.current = observer;
    if (rootRef.current) observer.observe(rootRef.current);
    slotElementsRef.current.forEach((element) => observer.observe(element));
    window.addEventListener("resize", scheduleMeasure);
    return () => {
      observer.disconnect();
      resizeObserverRef.current = null;
      window.removeEventListener("resize", scheduleMeasure);
      if (measureFrameRef.current !== null)
        cancelAnimationFrame(measureFrameRef.current);
    };
  }, [scheduleMeasure]);

  /**
   * Set once the first arrangement has been seeded and measured, so the reveal below and
   * the motion above are armed exactly once and never re-armed by a later render — a
   * change of storage key (the profile landing, which renames the key) must not hide the
   * dock a second time.
   */
  const animateArmedRef = useRef(false);
  useEffect(() => {
    // MOTION IS ARMED ONLY AFTER THE PANES ARE WHERE THEY BELONG. The dock mounts with
    // its shipped default layout and receives the reader's saved arrangement a moment
    // later, so arming on the first frame made that hand-over a visible slide: the panes
    // travelled from the default boxes to the saved ones just as the global preloader
    // lifted. Waiting for the seed AND for the first measurement of it means the first
    // painted arrangement is the final one, and the transition is left for what it is
    // for — a collapse, a restore, a resize.
    if (animateArmedRef.current) return undefined;
    if (hydratedForKey !== storageKey) return undefined;
    if (rects.size === 0) return undefined;
    if (typeof requestAnimationFrame === "undefined") {
      animateArmedRef.current = true;
      setAnimate(true);
      return undefined;
    }
    const frameId = requestAnimationFrame(() => {
      animateArmedRef.current = true;
      setAnimate(true);
    });
    return () => cancelAnimationFrame(frameId);
  }, [hydratedForKey, storageKey, rects]);
  const onRevealRef = useRef(onReveal);
  onRevealRef.current = onReveal;
  useEffect(() => {
    if (animate) onRevealRef.current?.();
  }, [animate]);

  useEffect(() => {
    // Seed exactly once from the arrangement the host resolved for THIS storageKey.
    // Before it lands (or while the per-reader key is still resolving) the dock simply
    // shows its synchronously-seeded defaults.
    if (!hydrated) return;
    if (hydratedForKey === storageKey) return;
    memoryRef.current = savedLayout?.root ?? defaultsRef.current;
    // A PANE AWAY IS MINIFIED IN THE SEEDED TREE TOO. The away edge fires when the pane leaves,
    // and on a mode switch it lands on the outgoing tree a moment before this one replaces it:
    // the saved tree then showed the away pane's placeholder at full size (838 px in reading).
    if (savedLayout) {
      const seeded = reconcileLayout(
        savedLayout.root,
        layoutPanelIdsRef.current,
        defaultsRef.current,
        placeRef.current,
        floorRuleRef.current,
      );
      foldedByAwayRef.current = new Set(
        awayIdsRef.current.filter((panelId) => {
          const leaf = findLeafContaining(seeded.root, panelId);
          return Boolean(leaf && !leaf.collapsed);
        }),
      );
      setState({
        ...seeded,
        root: [...foldedByAwayRef.current].reduce(
          (root, panelId) => collapsePanel(root, panelId),
          seeded.root,
        ),
      });
    }
    setHydratedForKey(storageKey);
  }, [hydrated, savedLayout, storageKey, hydratedForKey]);

  // A LAYOUT EFFECT, so the reconciled tree commits before this case yields. Closing a case
  // releases its view transition from a passive effect of the same commit; a passive
  // reconcile rendered the new tree a commit later, after the "after" snapshot.
  useIsomorphicLayoutEffect(() => {
    setState((current) =>
      reconcileLayout(
        current.root,
        layoutPanelIds,
        defaultsRef.current,
        placeRef.current,
        floorRuleRef.current,
        memoryRef.current,
      ),
    );
    // Re-reconcile only when the layout identity changes; panel ids are read fresh.
  }, [layoutKey]);

  /** Guards the immediate (leading-edge) announcement of the hydrated layout. */
  const hasAnnouncedLayoutRef = useRef(false);
  const resetSeenRef = useRef(reset);
  useEffect(() => {
    // Skip the initial value: only a genuine bump resets. Wiping whatever the host has
    // saved is the host's own business; here we only re-seed the LIVE layout in place.
    if (resetSeenRef.current === reset) return;
    resetSeenRef.current = reset;
    // The defaults are not the reader's arrangement, and a gesture caught inside the
    // announcement window is what the reset was pressed to discard — so neither is
    // announced as a change, and the host's freshly emptied rows stay empty.
    sourceRef.current = "seed";
    memoryRef.current = defaultsRef.current;
    setState(
      reconcileLayout(
        defaultsRef.current,
        layoutPanelIdsRef.current,
        defaultsRef.current,
        placeRef.current,
        floorRuleRef.current,
      ),
    );
  }, [reset]);

  /** The announcement still waiting on its timer, or `null` once it has been made. */
  const pendingRef = useRef<((urgent?: boolean) => void) | null>(null);
  useEffect(() => {
    if (hydratedForKey !== storageKey) return;
    const whole = restoreAbsentPanels(
      state.root,
      memoryRef.current,
      floorRuleRef.current,
    );
    memoryRef.current = whole;
    if (!onLayout) return;
    // The layout has SETTLED: announce it with what produced it, and leave what that is
    // worth to the host — which persists a gesture, and attaches either to an error
    // report so a dock defect is not reported layout-blind. It rides a debounce so a
    // drag does not pay for it, except the FIRST settled layout, announced immediately.
    const announce = (urgent = false) => {
      pendingRef.current = null;
      const source = sourceRef.current;
      sourceRef.current = "seed";
      // The reader's tree, not the view: a fold made only because a pane is away is not saved.
      const saved = [...foldedByAwayRef.current].reduce(
        (root, panelId) => expandPanel(root, panelId),
        whole,
      );
      onLayout(saved === state.root ? state : { root: saved }, source, urgent);
    };
    if (!hasAnnouncedLayoutRef.current) {
      hasAnnouncedLayoutRef.current = true;
      announce();
    }
    const timerId = window.setTimeout(announce, tuning.announce);
    pendingRef.current = announce;
    return () => window.clearTimeout(timerId);
  }, [state, storageKey, hydratedForKey, onLayout, tuning.announce]);

  useEffect(() => {
    // A PAGE GOING AWAY MUST NOT SWALLOW THE LAST GESTURE EITHER. A reload or a closed tab
    // inside the debounce window dropped the width the reader had just set; the pending
    // announcement goes out at once, marked urgent so the host writes it without waiting.
    const flush = () => pendingRef.current?.(true);
    window.addEventListener("pagehide", flush);
    return () => window.removeEventListener("pagehide", flush);
  }, []);

  useEffect(
    // A CHANGE OF KEY MUST NOT SWALLOW THE LAST GESTURE. The effect above clears its
    // timer when the key changes, and the new key announces nothing until it has
    // re-seeded — so a seam released and a case opened inside the same debounce window
    // lost the width the reader had just set. The pending announcement is read from the
    // ref at cleanup time, so it carries the arrangement and the callback that belonged
    // to the OUTGOING key.
    () => () => {
      pendingRef.current?.();
    },
    [storageKey],
  );

  /**
   * Live root model for callbacks that must read the CURRENT tree, not the one captured
   * when they were created — chiefly the resize gesture, which re-reads the split it is
   * dragging on every pointer move.
   */
  const rootModelRef = useRef(state.root);
  rootModelRef.current = state.root;
  /** Resolves a split by id from the current model (for the live resize gesture). */
  const resolveSplit = useCallback(
    (splitId: string) => findSplitById(rootModelRef.current, splitId),
    [],
  );
  const handleResizeSplit = useCallback((splitId: string, sizes: number[]) => {
    sourceRef.current = "user";
    setState((current) => ({
      root: resizeSplit(current.root, splitId, sizes),
    }));
  }, []);
  /**
   * Re-applies every pane's declared minimum against the length just measured, and
   * commits the result only when it moved a share.
   *
   * It commits through `setState` like a drop does, so the arrangement is announced to
   * the host on the same path as any other change and the boxes follow on the render it
   * causes — there is no second mechanism to keep in step. Nothing happens when no share
   * was under its floor, which is the common case and the reason the equality check is
   * here rather than a re-render every measurement.
   */
  applyFloorsRef.current = useCallback(() => {
    setState((current) => {
      const floored = normalize(current.root, floorRuleRef.current);
      return sameShares(current.root, floored) ? current : { root: floored };
    });
  }, []);
  /**
   * The tree the standing hop was built from, and the tree it produced.
   *
   * A RELEASE COMMITS THE NODES ALREADY ON SCREEN, never a fresh computation of the same
   * drop. Every leaf and split id is session-unique (`layoutModel.createNodeId`), so
   * running `applyDrop` a second time yields a structurally identical tree whose ids are
   * all different: the skeleton unmounted the hopped slots and mounted new ones, the
   * dropped pane's leaf id vanished from the measured map for a frame, its box went
   * `_hidden` — opacity 0 — and then faded back in. Measured live: the pane blinked out
   * and took ~100ms to return on EVERY drop that followed a hop.
   */
  const hopCommitRef = useRef<{
    from: DockNode;
    panelId: PanelId;
    target: DropTarget;
    root: DockNode;
    /** Whether that tree is the one on screen, so its geometry is measured and promotable. */
    drawn: boolean;
  } | null>(null);
  /**
   * Builds the tree a release would commit, unless the standing one already is it.
   *
   * A release resolves its OWN point synchronously, so the place can change in the very
   * event that ends the gesture — and the effect that keeps `hopCommitRef` runs a render
   * later. Without this the release fell through to a second `applyDrop` of the same drop,
   * whose node ids are all fresh.
   *
   * @param drag - The drag as it stands after the release point was resolved.
   */
  const settleHop = useCallback((drag: DockDragState | null) => {
    const from = hopFromRef.current;
    if (!drag?.target || !from) return;
    const shown = hopCommitRef.current;
    if (
      shown &&
      shown.from === from &&
      shown.panelId === drag.panelId &&
      targetKey(shown.target) === targetKey(drag.target)
    )
      return;
    hopCommitRef.current = {
      from,
      panelId: drag.panelId,
      target: drag.target,
      root: applyDrop(
        from,
        drag.panelId,
        drag.target,
        floorRuleRef.current,
        outerEdgeShareRef.current,
      ),
      // Built here, so it has never been laid out and nothing has measured it.
      drawn: false,
    };
  }, []);
  const handleDrop = useCallback((panelId: PanelId, target: DropTarget) => {
    sourceRef.current = "user";
    const shown = hopCommitRef.current;
    // THE PROMISE A HOP MADE IS KEPT WITH THE VERY TREE THAT MADE IT — same node ids,
    // so nothing remounts. Decided here rather than inside the updater, which React may
    // replay and which must therefore stay pure; `rootModelRef` is the live root.
    if (
      shown &&
      shown.from === rootModelRef.current &&
      shown.panelId === panelId &&
      targetKey(shown.target) === targetKey(target)
    ) {
      // AND WITH THE GEOMETRY THAT TREE IS ALREADY DRAWN AT — but only when it IS drawn.
      // Without this the content layer would render the committed tree against the map
      // measured for the OLD one: the moved pane's new leaf id is absent, its box takes
      // `_hidden` — opacity 0 — and the measurement one effect later puts it right. That
      // frame is never painted, but the browser has already seen opacity 0 and tweens it
      // back up: the pane blinks out and fades in on every drop, measured at ~100ms each
      // time. A tree built by the release itself has no geometry of its own, and handing
      // it the previous hop's would place every pane by the wrong rectangle.
      const measured = shown.drawn ? hopRectsRef.current : null;
      if (measured) {
        liveRectsRef.current = measured;
        rectsRef.current = measured;
        hopRectsRef.current = null;
        setRects(measured);
      }
      setState({ root: shown.root });
      return;
    }
    setState((current) => {
      // Revalidate the resolved target against the CURRENT model at commit time: a
      // structural change (case open/close reconcile, another drop) can land between
      // hover-resolution and release. A vanished leaf, or a dragged panel that no
      // longer exists, is a safe no-op.
      if (!findLeafContaining(current.root, panelId)) return current;
      if (target.kind !== "edge" && !findLeafById(current.root, target.leafId))
        return current;
      return {
        root: applyDrop(
          current.root,
          panelId,
          target,
          floorRuleRef.current,
          outerEdgeShareRef.current,
        ),
      };
    });
  }, []);
  /**
   * A pane that goes AWAY (its content moved to another window) is minified to its rail, and one that
   * comes back is restored, as the reader's own minify and restore would be. Only the change is
   * acted on: while a pane stays away the reader may restore or minify it freely.
   */
  const awayKey = panels
    .filter((panel) => panel.away || panel.folded)
    .map((panel) => panel.id)
    .join("\n");
  const awayRef = useRef<ReadonlySet<PanelId>>(new Set());
  useEffect(() => {
    const now = new Set<PanelId>(
      awayKey ? (awayKey.split("\n") as PanelId[]) : [],
    );
    const before = awayRef.current;
    awayRef.current = now;
    const left = [...now].filter((panelId) => !before.has(panelId));
    const returned = [...before].filter((panelId) => !now.has(panelId));
    if (!left.length && !returned.length) return;
    // Decided here, not in the updater, which React may run twice: the fold set is a ref.
    const folded = foldedByAwayRef.current;
    const toFold = left.filter((panelId) => {
      const leaf = findLeafContaining(stateRootRef.current, panelId);
      return Boolean(leaf && !leaf.collapsed);
    });
    // Only the fold this dock made is undone: a pane the reader minified stays minified.
    const toRestore = returned.filter((panelId) => folded.has(panelId));
    toFold.forEach((panelId) => folded.add(panelId));
    toRestore.forEach((panelId) => folded.delete(panelId));
    if (!toFold.length && !toRestore.length) return;
    sourceRef.current = "user";
    setState((current) => ({
      root: toRestore.reduce(
        (root, panelId) => expandPanel(root, panelId),
        toFold.reduce(
          (root, panelId) => collapsePanel(root, panelId),
          current.root,
        ),
      ),
    }));
  }, [awayKey]);
  /** Minifies a pane in place to a rail; the fold is the reader's own from then on. */
  const handleCollapse = useCallback((panelId: PanelId) => {
    foldedByAwayRef.current.delete(panelId);
    sourceRef.current = "user";
    setState((current) => ({ root: collapsePanel(current.root, panelId) }));
  }, []);
  /** Restores a minified pane to its exact place and size. */
  const handleExpand = useCallback((panelId: PanelId) => {
    foldedByAwayRef.current.delete(panelId);
    sourceRef.current = "user";
    setState((current) => ({ root: expandPanel(current.root, panelId) }));
  }, []);
  /** The host's one-off order, acted on once per nonce. */
  const commandSeenRef = useRef(command?.nonce ?? null);
  useEffect(() => {
    if (!command || commandSeenRef.current === command.nonce) return;
    commandSeenRef.current = command.nonce;
    if (command.kind === "collapse") return handleCollapse(command.panelId);
    if (command.kind === "expand") return handleExpand(command.panelId);
    if (command.kind === "move") {
      const beside = command.besidePanelId
        ? findLeafContaining(rootModelRef.current, command.besidePanelId)
        : null;
      if (command.besidePanelId && !beside) return;
      return handleDrop(
        command.panelId,
        beside
          ? { kind: "leaf", leafId: beside.id, position: command.edge }
          : { kind: "edge", edge: command.edge },
      );
    }
    const order = command;
    foldedByAwayRef.current.clear();
    sourceRef.current = "user";
    setState((current) => {
      switch (order.kind) {
        case "swap":
          return {
            root: swapPanels(current.root, order.panelId, order.otherPanelId),
          };
        case "resize":
          return {
            root: resizePanel(
              current.root,
              order.panelId,
              order,
              floorRuleRef.current,
            ),
          };
        case "maximize":
          return { root: maximizePanel(current.root, order.panelId) };
        case "expandAll":
          return { root: restoreAll(current.root) };
        default:
          return current;
      }
    });
  }, [command, handleCollapse, handleExpand, handleDrop]);
  /** Which panes are minified now, told to the host on every change. */
  const foldedKey = collectLeaves(state.root)
    .filter((leaf) => leaf.collapsed)
    .flatMap((leaf) => leaf.panels)
    .sort()
    .join("\n");
  const onFoldRef = useRef(onFold);
  onFoldRef.current = onFold;
  useEffect(() => {
    onFoldRef.current?.(foldedKey ? foldedKey.split("\n") : []);
  }, [foldedKey]);
  /**
   * A drop is redundant when it targets the dragged pane's OWN leaf (an edge split off
   * a lone pane's own leaf just re-creates it; dropping a rail onto its own rail is a
   * no-op). Outer-edge drops always change something. Feeds {@link useDockDrag}.
   */
  const isRedundantDrop = useCallback(
    (panelId: PanelId, target: DropTarget) => {
      if (target.kind === "edge") return false;
      // JUDGED AGAINST THE ARRANGEMENT AT GRAB TIME, which is also what the hit-test reads.
      // The live tree is rearranging as the pane hops, so asking it which leaf the pane is
      // "already" in would answer with the leaf the last hop just made — and the pointer
      // returning to the pane's real home would read as a move rather than as coming back.
      const from = hopFromRef.current ?? state.root;
      const leaf = findLeafContaining(from, panelId);
      return !!leaf && leaf.id === target.leafId;
    },
    [state.root],
  );
  /**
   * Ids of collapsed leaves (rails). A rail is a fixed-width strip: the drag hit-test
   * treats it as a RAIL drop target (restore + dock beside) rather than a 5-zone leaf.
   */
  const collapsedLeafIds = useMemo(
    () =>
      new Set(
        collectLeaves(state.root)
          .filter((leaf) => leaf.collapsed)
          .map((leaf) => leaf.id),
      ),
    [state.root],
  );
  /** The revision each pane last showed while open, and which rails therefore pulse. */
  const railAttentionRef = useRef(EMPTY_RAIL_ATTENTION);
  const [attentionPanelIds, setAttentionPanelIds] = useState<
    ReadonlySet<PanelId>
  >(EMPTY_RAIL_ATTENTION.flagged);
  useEffect(() => {
    const railed = new Set(
      collectLeaves(state.root)
        .filter((leaf) => leaf.collapsed)
        .flatMap((leaf) => leaf.panels),
    );
    const next = resolveRailAttention(
      railAttentionRef.current,
      panels.map(({ id, revision }) => ({
        id,
        revision,
        collapsed: railed.has(id),
      })),
    );
    railAttentionRef.current = next;
    setAttentionPanelIds((current) =>
      haveSameIds(current, next.flagged) ? current : next.flagged,
    );
  }, [panels, state.root]);
  /**
   * Ids of leaves holding a PINNED pane. The hit-test skips them entirely, so no drop can
   * land on one, split one, or take its place; every other affordance a leaf has —
   * minify, close, its own seams — is untouched.
   */
  const pinnedLeafIds = useMemo(
    () =>
      new Set(
        collectLeaves(state.root)
          .filter((leaf) => panelById.get(leaf.activePanel)?.pinned)
          .map((leaf) => leaf.id),
      ),
    [state.root, panelById],
  );
  /**
   * Root edges no drop may reach.
   *
   * A pane pinned to an edge holds that WHOLE side of the dock, so the only outer band
   * still worth anything is the OPPOSITE one. Its own side would lay a pane outside it and
   * push it off the edge it is pinned to; the two sides across from it are worse — an
   * outer-edge drop spans the dock, so it would run a pane over the top or under the foot
   * of the pinned one and take away the full run it is pinned to hold.
   */
  const blockedEdges = useMemo(() => {
    const blocked = new Set<DropEdge>();
    for (const { pinned } of panels) {
      if (typeof pinned !== "string") continue;
      for (const edge of ALL_EDGES)
        if (edge !== OPPOSITE[pinned]) blocked.add(edge);
    }
    return blocked;
  }, [panels]);
  /**
   * The tree currently on screen and the rectangles measured from it — the live layout,
   * or the HOP while one stands. Held in refs so the drag's own handlers read
   * them at call time without being rebuilt on every measurement.
   */
  const renderedRootRef = useRef<DockNode>(state.root);
  // WRITTEN BY THE MEASUREMENT, NOT BY THE RENDER. It has to hold the geometry of the tree
  // ON SCREEN, and while a hop stands that geometry never reaches React at all — so a
  // per-render copy of `rects` would put the live numbers back under a hop's tree.
  const rectsRef = useRef(rects);
  /** The dock root's viewport origin, for the snapping done outside the render. */
  const originRef = useRef(origin);
  originRef.current = origin;
  /**
   * Puts the carried pane under the cursor, or puts it back. The box travels by its own
   * `transform`, written straight to the element so the memoized content layer — and any
   * iframe in it — is never reconciled by a pointer move. Its base is the slot its leaf
   * holds in the tree on screen; its SIZE is the one it was picked up at and never moves,
   * because a size tween on a box holding an embedded document re-lays that document out
   * on every frame of it.
   *
   * @param panelId - The pane being dragged.
   * @param carry - The pointer in dock-root pixels and the pane's own slot rect, or
   *   `null` to release the pane back onto that slot.
   */
  const carryPane = useCallback(
    (
      panelId: PanelId,
      carry: { pointer: { x: number; y: number }; rect: Rect } | null,
    ) => {
      const element = panelElementsRef.current.get(panelId);
      if (!element) return;
      if (carry === null) {
        // PUT BACK WHAT THE WRITER OWNS, DO NOT ERASE IT. Clearing `top/left/width/height`
        // would leave the pane with no size at all until something re-rendered it. Only
        // the offset is dropped, and the box tweens from wherever the hand left it into
        // the slot the layout has been holding open (see the `_carried` rules).
        carriedRef.current = null;
        element.style.transform = "";
        return;
      }
      const grab = grabRef.current;
      if (!grab) return;
      carriedRef.current = panelId;
      const { pointer, rect } = carry;
      const { width, height } = grab;
      // The base and the offset are written in ONE pass: the transform is measured from
      // `rect`, so the box's own `left`/`top` must be that same rect or the pane sits at
      // the difference between the two.
      element.style.left = `${rect.left}px`;
      element.style.top = `${rect.top}px`;
      element.style.width = `${width}px`;
      element.style.height = `${height}px`;
      element.style.transform = `translate(${pointer.x - grab.ratio.x * width - rect.left}px, ${
        pointer.y - grab.ratio.y * height - rect.top
      }px)`;
    },
    [],
  );

  const {
    dragState,
    beginDrag: armDrag,
    updateDrag,
    endDrag,
    cancelDrag,
    peek,
  } = useDockDrag({
    rootRef,
    // The hit-test is handed the LIVE layout's rectangles and only those. `rects` never
    // follows a hop, so it is that map by construction.
    rects,
    collapsedLeafIds,
    pinned: pinnedLeafIds,
    blocked: blockedEdges,
    onDrop: handleDrop,
    isRedundantDrop,
  });

  /**
   * Starts a drag, remembering the arrangement the pane is being lifted out of. Every hop
   * is computed from that one, and it is what "the pane's own place" means until the
   * gesture ends.
   */
  const beginDrag = useCallback(
    (panelId: PanelId, clientX: number, clientY: number) => {
      hopFromRef.current = rootModelRef.current;
      armDrag(panelId, clientX, clientY);
    },
    [armDrag],
  );

  /**
   * THE ARRANGEMENT AS IT WOULD BE IF THE PANE WERE LET GO WHERE IT IS. There is no
   * waiting and nothing is tinted: the moment the pointer resolves to a new place the
   * dock lays itself out as if the drop had happened, the neighbours make room on the
   * usual clock and the held pane travels into its new slot. Nothing is committed — the
   * reader is still holding it, and letting go, moving on or pressing Escape all still do
   * what they say.
   *
   * It is the SAME function that performs the real drop, so what is shown cannot drift
   * from what happens, and it is computed once per HOP rather than per render: every call
   * mints fresh node ids, and recomputing per frame would remeasure the whole dock.
   */
  const [hop, setHop] = useState<DockNode | null>(null);
  // THE LANDING IS A MOVE TOO: on the render that drops the carried pane its offset clears and
  // the box travels into its hole, so that render already wears the move class, and the window
  // stays open for the travel.
  const landing = useJustEnded(dragState !== null);
  useIsomorphicLayoutEffect(() => {
    if (landing) startMove();
  }, [landing, startMove]);
  const dragRef = useRef(dragState);
  dragRef.current = dragState;
  /**
   * The arrangement the pane was picked up out of. Every hop is computed from THIS, never
   * from the one on screen — hopping from the last hop would compound the moves, and the
   * pane would walk further from its origin with every zone it crossed instead of trying
   * each one in turn. It is also what "the pane's own place" means for the whole gesture.
   */
  const hopFromRef = useRef<DockNode | null>(null);
  // `target` is taken by the prop naming the pane the idle hint points at.
  const hopTarget = dragState?.target ?? null;
  const hopTargetId = targetKey(hopTarget);
  useEffect(() => {
    const drag = dragRef.current;
    const from = hopFromRef.current;
    if (!drag || !from || !hopTarget) {
      setHop(null);
      hopCommitRef.current = null;
      return;
    }
    const next = applyDrop(
      from,
      drag.panelId,
      hopTarget,
      floorRuleRef.current,
      outerEdgeShareRef.current,
    );
    // Kept beside the hop so the release commits THIS tree rather than mint a second one
    // with different ids — see `hopCommitRef`. It is about to be laid out and measured.
    hopCommitRef.current = {
      from,
      panelId: drag.panelId,
      target: hopTarget,
      root: next,
      drawn: true,
    };
    setHop(next);
    // `hopTargetId` is the whole trigger: the same place resolved twice is not a new hop.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hopTargetId]);
  /** The tree actually on screen: the hop while one stands, else the live layout. */
  const renderedRoot = hop ?? state.root;
  renderedRootRef.current = renderedRoot;
  hoppingRef.current = hop !== null;
  draggingRef.current = dragState !== null;
  /** The geometry of what is ON SCREEN — the hop's while one stands, else the live. */
  const shownRects = hopRects ?? rects;
  useIsomorphicLayoutEffect(() => {
    leafPanelRef.current = new Map(
      collectLeaves(renderedRoot).flatMap((leaf) =>
        leaf.panels
          .filter((id) => panelById.has(id))
          .map((id) => [leaf.id, id] as [string, PanelId]),
      ),
    );
    emptyLeafIdsRef.current = new Set(
      collectLeaves(renderedRoot)
        .filter((leaf) => !leaf.panels.some((id) => panelById.has(id)))
        .map((leaf) => leaf.id),
    );
    measure();
    // `hop` IS A DEPENDENCY IN ITS OWN RIGHT, not a duplicate of `renderedRoot`. A
    // release commits the hopped tree itself, so `renderedRoot` goes from the hop to
    // `state.root` WITHOUT CHANGING IDENTITY — the same object — while what a measurement
    // means changes completely: it must stop feeding `hopRects` and publish `rects`,
    // which is what the content layer positions from. Without this the dropped pane never
    // got a rect and stayed hidden.
  }, [renderedRoot, hop, panelById, measure]);

  /**
   * Ids of leaves that currently hold mounted content (any of their panels has a
   * descriptor). Passed to the skeleton so a divider is drawn only where it borders
   * content — contentless leaves (the idle empty canvas) show no stray internal lines.
   */
  const contentLeafIds = useMemo(
    () =>
      new Set(
        collectLeaves(renderedRoot)
          .filter((leaf) => leaf.panels.some((id) => panelById.has(id)))
          .map((leaf) => leaf.id),
      ),
    [renderedRoot, panelById],
  );

  /**
   * Bounding box of the empty-canvas region: the union of skeleton leaf rects whose
   * panels currently have no mounted content. `null` when every leaf holds content.
   *
   * Snapped exactly as `syncBoxes` snaps it, because the two write the same element: this
   * is what React renders it from, that is what moves it between renders (a seam drag),
   * and a difference between them would be a jump on the frame the other one ran.
   */
  const emptyRegionBox = useMemo<Rect | null>(() => {
    const region = boundsOf(
      collectLeaves(renderedRoot)
        .filter((leaf) => !leaf.panels.some((id) => panelById.has(id)))
        .map((leaf) => shownRects.get(leaf.id))
        .filter((rect): rect is Rect => !!rect),
    );
    return region && snapRect(region, origin);
  }, [renderedRoot, shownRects, panelById, origin]);

  /**
   * Viewport rect the idle hint points at: the lower edge of the pane's own toolbar when its
   * content marks one (`data-pane-toolbar`), otherwise the HEADER STRIP of the pane, or `null`
   * while that pane is not on screen (no such pane, no descriptor mounted, collapsed to
   * a rail, unmeasured). The strip rather than the whole pane: a reader sent to a pane is
   * sent to the name at the top of it, and an arrow aimed at the whole box points at
   * whatever happens to be half-way down. The header is the first thing in a pane's box,
   * so its own height is read from there and the pane's height stands in until it is.
   */
  const targetRect = useMemo<Rect | null>(() => {
    if (!target || !panelById.has(target)) return null;
    const leaf = findLeafContaining(renderedRoot, target);
    if (!leaf || leaf.collapsed) return null;
    const rect = shownRects.get(leaf.id);
    if (!rect) return null;
    const box = panelElementsRef.current.get(target);
    // A PANE WITH ITS OWN TOOLBAR IS POINTED AT BELOW IT: the content marks its bar
    // (`data-pane-toolbar`), and the arrow lands on that bar's lower edge — where the
    // pane's own list begins — rather than on the name above it.
    const bar = box?.querySelector("[data-pane-toolbar]");
    if (bar instanceof HTMLElement && bar.clientHeight > 0) {
      const edge = bar.getBoundingClientRect();
      return {
        left: edge.left,
        top: edge.bottom - 1,
        width: edge.width,
        height: 1,
      };
    }
    const head = box?.firstElementChild;
    const height =
      head instanceof HTMLElement && head.clientHeight > 0
        ? head.clientHeight
        : rect.height;
    return {
      left: rect.left + origin.left,
      top: rect.top + origin.top,
      width: rect.width,
      height,
    };
  }, [target, panelById, renderedRoot, shownRects, origin]);

  /**
   * A drag can end without the shield seeing it — Escape, a window blur, a browser-raised
   * pointercancel — and a pane left holding a transform would sit off its own box for
   * good. So the carry is released whenever no drag is live, whatever ended it.
   */
  useEffect(() => {
    if (dragState) return;
    carriedRef.current = null;
    panelElementsRef.current.forEach((element) => {
      if (element.style.transform) element.style.transform = "";
    });
    grabRef.current = null;
    hopFromRef.current = null;
    dragPointRef.current = null;
    if (
      dragFrameRef.current !== null &&
      typeof cancelAnimationFrame !== "undefined"
    ) {
      cancelAnimationFrame(dragFrameRef.current);
      dragFrameRef.current = null;
    }
  }, [dragState]);

  /**
   * Puts every box back over its slot once no drag is live. A gesture writes box geometry
   * by hand and a cancel commits nothing, so React has nothing to re-write and only this
   * puts them back. `rects` and `renderedRoot` are the trigger rather than the input: the
   * pass reads the DOM those two have just laid out.
   */
  useEffect(() => {
    if (dragState) return;
    syncBoxes();
  }, [dragState, rects, renderedRoot, syncBoxes]);

  const nonFillablePanelIds = useMemo(
    () =>
      new Set(
        panels
          .filter((panel) => panel.fills === false)
          .map((panel) => panel.id),
      ),
    [panels],
  );

  /** The registrar and the resize callbacks, as one stable object the skeleton threads down. */
  const resizeGear = useMemo(
    () => ({
      registerSlot,
      onResizeSplit: handleResizeSplit,
      onResizeLive: handleResizeLive,
      onResizeSync: syncBoxes,
      resolveSplit,
      floor: floorRule,
      snap: snapRule,
      dragThreshold: tuning.dragThreshold,
    }),
    [
      registerSlot,
      handleResizeSplit,
      handleResizeLive,
      syncBoxes,
      resolveSplit,
      floorRule,
      snapRule,
      tuning.dragThreshold,
    ],
  );

  /**
   * Puts the pointer left by the last move through the hit-test. One pass per frame, so a
   * pointer reporting faster than the screen refreshes cannot cost more than one
   * resolution a frame — and a resolution that lands on the same place writes nothing.
   */
  const resolveToPointer = useCallback(() => {
    const point = dragPointRef.current;
    const drag = dragRef.current;
    if (!point || !drag) return;
    const pointer = updateDrag(point.x, point.y);
    const leaf = findLeafContaining(renderedRootRef.current, drag.panelId);
    const measured = leaf ? rectsRef.current.get(leaf.id) : undefined;
    if (!pointer || !measured) return;
    carryPane(drag.panelId, {
      pointer,
      rect: snapRect(measured, originRef.current),
    });
  }, [updateDrag, carryPane]);

  /**
   * THE HAND KEEPS THE PANE WHEN THE FLOOR MOVES. A hop rebuilds the arrangement, so the
   * slot the carried pane's base is measured from is a different rectangle one commit
   * later; without re-measuring against it the pane would sit at the difference between
   * the old slot and the new one — visibly jumping away from the cursor on every hop.
   */
  useEffect(() => {
    if (!dragState) return;
    resolveToPointer();
    // The geometry of the arrangement on screen arrives one commit after the tree does,
    // so both are dependencies.
  }, [hop, dragState, rects, hopRects, resolveToPointer]);

  /**
   * The content layer: one iframe-stable box per descriptor, positioned to its leaf's
   * measured rect (or hidden when its pane is collapsed / not open). Memoized so a drag
   * (which only changes `dragState`) never reconciles this heavy layer — a mounted iframe
   * and every panel body stay untouched while dragging.
   */
  const vacancy = useMemo<Rect | undefined>(() => {
    if (!dragState) return undefined;
    const leaf = findLeafContaining(renderedRoot, dragState.panelId);
    const measured = leaf ? shownRects.get(leaf.id) : undefined;
    return measured ? snapRect(measured, origin) : undefined;
  }, [dragState, renderedRoot, shownRects, origin]);

  const contentLayer = useMemo(
    () => (
      <div className={styles.contentLayer}>
        {panels.map((panel) => {
          // THE LIVE TREE, NEVER THE HOP. A hop moves the pane BOXES, by hand
          // (`syncBoxes`); if it moved them from here every place the reader tried would
          // reconcile this whole layer — every pane body, and the viewer's iframe with
          // them — which is the lag a reader feels while dragging.
          const leaf = findLeafContaining(state.root, panel.id);
          const measured = leaf ? rects.get(leaf.id) : undefined;
          const rect = measured ? snapRect(measured, origin) : undefined;
          // A leaf holds exactly this one pane, so it shows unless its leaf is collapsed
          // to a rail (or idle without a rect).
          const isVisible = !!leaf && !leaf.collapsed && !!rect;
          // FOLDED IS NOT THE SAME AS ABSENT. A pane collapsed to a rail still has a box
          // and a rect to travel to, so it folds onto the rail over the product's own
          // clock; a pane with no leaf or no measurement has nowhere to go and keeps the
          // instant hide. The stylesheet needs the difference, which only this can tell.
          const isFolded = !!leaf && leaf.collapsed && !!rect;
          // A CLOSED PANE LEAVES IN PLACE. With no leaf it has no rect of its own; it keeps the
          // last one it had and fades out there on the exit motion while its neighbours take
          // the room, rather than blinking out.
          if (rect) lastRectsRef.current.set(panel.id, rect);
          const closingRect = leaf
            ? undefined
            : lastRectsRef.current.get(panel.id);
          const boxRect = rect ?? closingRect;
          // Inline MEASURED GEOMETRY: top/left/width/height are runtime pixel values read
          // from `getBoundingClientRect` (see `measure`), not authored CSS — so they are the
          // sanctioned exception to the dock's rem-only / CSS-Modules rules, which govern
          // authored styles only. The box is positioned in raw px to overlay its leaf slot's
          // exact rect (sub-pixel floats kept deliberately; see `measure`).
          const boxStyle: CSSProperties = {
            ...(boxRect
              ? {
                  top: boxRect.top,
                  left: boxRect.left,
                  width: boxRect.width,
                  height: boxRect.height,
                }
              : {}),
            // Hide via BOTH visibility and opacity. `visibility:hidden` keeps the box out
            // of the a11y/tab order; `opacity:0` applies to the whole subtree and cannot
            // be overridden by a descendant (so a collapsed pane's content never bleeds
            // through its rail). Unlike `display:none` neither drops layout nor reloads
            // a mounted iframe. The opacity is the STYLESHEET'S (`._hidden`), not
            // an inline value: an inline one outranks `@starting-style` and would take the
            // fade with it.
            visibility: isVisible ? "visible" : "hidden",
            // THE PANE IN THE HAND IS A PASSENGER, NOT A TARGET. Its box rides above the
            // drag shield (`--layer-carriedPane`) and the grip is held under the cursor by
            // construction, so with pointer events left on it swallowed the very moves the
            // shield exists to catch. Measured on the real page: 8 of 12 moves in one drag
            // never reached the shield, so the resolved target trailed the hand — and a
            // release over the pane's own header skipped the shield's synchronous hit-test
            // entirely and committed a place the hand had already left, which is why a drop
            // on the dock's right and bottom outer edges did nothing at all.
            pointerEvents:
              isVisible && dragState?.panelId !== panel.id ? "auto" : "none",
            // THE NAME THE BROWSER SNAPSHOTS THIS BOX UNDER — OFFERED, NOT CLAIMED. A name
            // is a document-wide claim: a named box is lifted out of the page's own snapshot
            // into a layer of its own for EVERY view transition in the document, not only
            // the one that wants it. Named unconditionally, the panes would float above the
            // settings dialog's blurred scrim while a section changed (the scrim's snapshot
            // would have a hole where they stand, so nothing left to blur) and above the
            // preloader's veil during its hand-off. So the box only publishes the name;
            // the stylesheet takes it for the transition that asks for it by type. Punctuation
            // in a panel id is not a custom-ident, so it is folded to dashes. A custom
            // property is not part of `CSSProperties`.
            ...withVars({
              "--paneName": `pane-${panel.id.replace(/[^a-zA-Z0-9]+/g, "-")}`,
            }),
            // Publish the consumer-supplied pulse hue as a local CSS variable the glow
            // overlay reads, so all colour lives at the call site and the dock stays
            // impersonal.
            ...(panel.pulseColor
              ? withVars({ "--panePulseColor": panel.pulseColor })
              : {}),
          };
          return (
            <div
              key={panel.id}
              className={[
                styles.panelBox,
                chromeStyles.box,
                isVisible ? null : styles._hidden,
                isFolded ? styles._folded : null,
                closingRect ? styles._closing : null,
                // THE CARRY IS REACT'S TO DECLARE. Added by hand it was wiped by the next
                // render of this layer, and with it the only mark saying which box was in
                // the reader's hand.
                dragState?.panelId === panel.id ? styles._carried : null,
              ]
                .filter(Boolean)
                .join(" ")}
              data-panel-box={true}
              data-pane={panel.id}
              data-carried={dragState?.panelId === panel.id || undefined}
              data-chrome={panel.chrome ?? "pane"}
              data-variant={panel.variant}
              data-focused={panel.focused || undefined}
              data-highlighted={panel.highlighted || undefined}
              onPointerDownCapture={
                onPanePress ? () => onPanePress(panel.id) : undefined
              }
              style={boxStyle}
              aria-hidden={!isVisible}
              ref={(element) => {
                const elements = panelElementsRef.current;
                if (element) elements.set(panel.id, element);
                else elements.delete(panel.id);
              }}
            >
              {panel.chrome === "none" ? null : (
                <DockPaneHeader
                  dragThreshold={tuning.dragThreshold}
                  revealed={shownNotePanelIds.has(panel.id)}
                  onActionUsed={() =>
                    setPromptedPanelIds((prompted) =>
                      prompted.has(panel.id)
                        ? prompted
                        : new Set(prompted).add(panel.id),
                    )
                  }
                  title={panel.title}
                  actions={panel.actions}
                  close={panel.close}
                  onMinify={
                    panel.minifiable === false
                      ? undefined
                      : () => handleCollapse(panel.id)
                  }
                  doublePressMs={tuning.double}
                  minifyLabel={copy.minifyPane}
                  minifyHint={copy.minifyPaneHint}
                  titleHint={panel.hint}
                  dragHint={copy.dragToMoveHint}
                  pin={panel.pin}
                  onDragStart={
                    panel.movable === false || panel.pinned
                      ? undefined
                      : (clientX, clientY) => {
                          const root = rootRef.current?.getBoundingClientRect();
                          const point = {
                            x: clientX - (root?.left ?? 0),
                            y: clientY - (root?.top ?? 0),
                          };
                          grabRef.current = {
                            ratio: rect
                              ? {
                                  x:
                                    rect.width > 0
                                      ? (point.x - rect.left) / rect.width
                                      : 0.5,
                                  y:
                                    rect.height > 0
                                      ? (point.y - rect.top) / rect.height
                                      : 0.5,
                                }
                              : { x: 0.5, y: 0.5 },
                            width: rect ? rect.width : 0,
                            height: rect ? rect.height : 0,
                          };
                          beginDrag(panel.id, clientX, clientY);
                          if (rect)
                            carryPane(panel.id, { pointer: point, rect });
                        }
                  }
                />
              )}
              <DockPanelBody
                width={rect ? rect.width : undefined}
                inert={panel.inert ?? false}
                blur={panel.blur ?? false}
                notice={panel.notice}
              >
                {panel.content}
              </DockPanelBody>
              {panel.note && shownNotePanelIds.has(panel.id) ? (
                <PaneNote note={panel.note} />
              ) : null}
              {panel.pulsing ? (
                <div className={chromeStyles.panePulse} aria-hidden={true} />
              ) : null}
            </div>
          );
        })}
      </div>
    ),
    [
      panels,
      state.root,
      rects,
      copy,
      beginDrag,
      handleCollapse,
      carryPane,
      shownNotePanelIds,
      origin,
      dragState?.panelId,
      onPanePress,
    ],
  );

  /**
   * The split-tree skeleton. Memoized so a drag never reconciles it (no `dragState`
   * dependency).
   */
  const skeleton = useMemo(
    () => (
      <div className={styles.skeletonLayer} data-dock-skeleton={true}>
        {renderDockChild(
          renderedRoot,
          resizeGear,
          contentLeafIds,
          nonFillablePanelIds,
        )}
      </div>
    ),
    [renderedRoot, resizeGear, contentLeafIds, nonFillablePanelIds],
  );

  /**
   * The in-place rails for collapsed panes, each positioned over its (now thin) slot.
   * Memoized so a drag never reconciles them.
   */
  const rails = useMemo(
    () =>
      collectLeaves(renderedRoot)
        .filter((leaf) => leaf.collapsed)
        .map((leaf) => {
          const panelId = leaf.panels.find((id) => panelById.has(id));
          const panel = panelId ? panelById.get(panelId) : undefined;
          const measured = shownRects.get(leaf.id);
          const rect = measured ? snapRect(measured, origin) : undefined;
          if (!panel || !panelId || !rect) return null;
          return (
            <DockPaneRail
              key={leaf.id}
              dragThreshold={tuning.dragThreshold}
              ref={(element: HTMLDivElement | null) => {
                if (element) railElementsRef.current.set(leaf.id, element);
                else railElementsRef.current.delete(leaf.id);
              }}
              // A rail is one narrow rotated line, so the pane's facts are flattened
              // into the same dot-separated chain the header shows rather than
              // punctuated differently here.
              title={joinPaneSegments(panel.title)}
              // Measured geometry (px runtime rect), exempt from the rem-only rule — see
              // the content-box note above; the rail overlays its collapsed slot's rect.
              style={{
                top: rect.top,
                left: rect.left,
                width: rect.width,
                height: rect.height,
              }}
              restoreLabel={copy.restorePane}
              restoreHint={copy.restorePaneHint}
              railHint={copy.railHint}
              onRestore={() => handleExpand(panelId)}
              pin={panel.pin}
              variant={panel.variant}
              attention={attentionPanelIds.has(panelId)}
              onDragStart={
                panel.movable === false || panel.pinned
                  ? undefined
                  : (clientX, clientY) => beginDrag(panelId, clientX, clientY)
              }
            />
          );
        }),
    [
      renderedRoot,
      shownRects,
      panelById,
      copy,
      handleExpand,
      beginDrag,
      origin,
      attentionPanelIds,
    ],
  );

  return (
    <div
      ref={rootRef}
      className={[
        styles.dock,
        // NOTHING IS SHOWN UNTIL THE PANES ARE WHERE THEY BELONG. The dock mounts with
        // its shipped default arrangement and receives the reader's saved one a moment
        // later; painting both meant the panes visibly took their places just as the
        // global preloader was fading, which reads as the page shuffling itself into
        // order. The root is laid out and measured while hidden, and revealed on the
        // frame the measured arrangement is ready — so the first thing seen is the last
        // thing that would have been seen anyway.
        animate ? null : styles._settling,
        // Boxes tween only inside a move (a new arrangement, a landing, a carried pane), never
        // while the dock itself is resized and its rects follow the frame.
        animate && !isResizing && (moving || landing || dragState !== null)
          ? styles._animated
          : null,
        isGliding ? styles._gliding : null,
      ]
        .filter(Boolean)
        .join(" ")}
      data-settling={animate ? undefined : true}
      data-dock-animated={animate && !isResizing ? true : undefined}
    >
      <DockResizingContext.Provider value={isResizing}>
        {contentLayer}
        {skeleton}
        {rails}
        {dragState && vacancy ? (
          <div
            className={styles.vacancy}
            data-dock-vacancy={true}
            // Measured geometry (px runtime rect), exempt from the rem-only rule — see the
            // content-box note above; the hole overlays the dragged pane's own slot.
            style={{
              top: vacancy.top,
              left: vacancy.left,
              width: vacancy.width,
              height: vacancy.height,
            }}
            aria-hidden={true}
          />
        ) : null}
        {idleHint && emptyRegionBox ? (
          <div
            ref={idleRegionRef}
            className={styles.idleHint}
            // Measured geometry (px runtime rect), exempt from the rem-only rule — see the
            // content-box note above; the hint overlays the empty-canvas region's union rect.
            style={{
              top: emptyRegionBox.top,
              left: emptyRegionBox.left,
              width: emptyRegionBox.width,
              height: emptyRegionBox.height,
            }}
          >
            {typeof idleHint === "function" ? idleHint(targetRect) : idleHint}
          </div>
        ) : null}
        {dragState ? (
          <div
            className={styles.dragShield}
            data-drag-shield={true}
            onPointerMove={(event) => {
              // ONE CARRY PASS PER FRAME, AND NOTHING MEASURED IN IT. A pointer reports
              // faster than the screen refreshes, and reading the dock's rectangle and writing
              // React state per report would cost a full reconciliation of the dock per
              // event. So the position is put aside, the
              // frame moves the pane by its own `transform`, and React hears only when the
              // place under the cursor actually changes.
              dragPointRef.current = { x: event.clientX, y: event.clientY };
              if (dragFrameRef.current !== null) return;
              if (typeof requestAnimationFrame === "undefined") {
                resolveToPointer();
                return;
              }
              dragFrameRef.current = requestAnimationFrame(() => {
                dragFrameRef.current = null;
                resolveToPointer();
              });
            }}
            onPointerUp={(event) => {
              // THE RELEASE DOES NOT WAIT FOR A FRAME. Pointer moves are coalesced into one
              // pass per frame, so a release arriving before that frame runs would commit
              // the place resolved at the PREVIOUS position. The pending frame is dropped
              // and the release point put through the hit-test right here, synchronously,
              // so what the drop reads is where the hand actually let go.
              if (
                dragFrameRef.current !== null &&
                typeof cancelAnimationFrame !== "undefined"
              )
                cancelAnimationFrame(dragFrameRef.current);
              dragFrameRef.current = null;
              dragPointRef.current = null;
              updateDrag(event.clientX, event.clientY);
              // AND THE TREE IT COMMITS IS BUILT HERE, before the drop is fired. The line
              // above can resolve a NEW place in this same event, while `hopCommitRef` is
              // kept by an effect that runs a render later — so the drop would have found
              // the previous place there and committed by computing `applyDrop` a second
              // time, minting node ids the skeleton has to remount.
              settleHop(peek());
              // THE HOLE IS ALREADY WHERE THE PANE IS GOING; only the offset has to go. The
              // box then travels out of the reader's hand and into that slot on the dock's
              // own clock, and the arrangement it lands in is the one already on screen.
              carryPane(dragState.panelId, null);
              setHop(null);
              endDrag();
            }}
            // A cancel (not a normal up) ABORTS: the pane hops back to the place it was
            // picked up from, and nothing is committed.
            onPointerCancel={() => {
              carryPane(dragState.panelId, null);
              setHop(null);
              cancelDrag();
            }}
          />
        ) : null}
      </DockResizingContext.Provider>
    </div>
  );
};

export default DockRoot;
