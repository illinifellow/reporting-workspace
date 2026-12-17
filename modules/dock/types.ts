/**
 * @file modules/dock/types — the shared type vocabulary for the workstation
 * dock engine: the panel-id conventions, the immutable layout tree
 * (splits + leaves), the persisted dock state, measured geometry rectangles, the
 * panel content descriptors the host feeds in, and the drag/drop position union.
 *
 * This is the single source of truth every other dock file imports from. It is
 * deliberately content-agnostic: a split may hold any number of children at any
 * nesting depth, and a {@link PanelId} is a plain string, so a host may mint as many
 * panes of as many kinds as it likes without a schema change. No runtime
 * dependencies.
 *
 * ONE PANE PER LEAF: there is NO tab stacking — a leaf holds exactly one panel, so
 * two panels can never share an area. The only way to place a pane beside another
 * is an edge split (there is no centre/tabify drop). This bounds the state space:
 * every area is a single-pane leaf, split from its neighbours by resizable seams.
 *
 * COLLAPSE MODEL (position-preserving, VS Code activity-bar style): a minified pane
 * stays in the layout tree IN ITS OWN SLOT — its leaf is merely flagged
 * {@link DockLeaf.collapsed}, keeping its exact position and split fraction — and
 * renders as a thin vertical rail there while its siblings reflow into the freed
 * space. Because nothing structural changes, restoring (clearing the flag) returns
 * the pane to the identical place and size; neighbours (rails or panes) keep their
 * relative left→right order untouched. In the default arrangement the collapsed
 * panes read as a left→right rail run that grows rightward.
 */
import type { ReactNode } from "react";
import type { PaneHeaderSegment } from "@/components/paneSegments";
import type { PaneVeilNotice } from "@/components/paneVeil";

/**
 * A host-granted "this pane can be closed" capability.
 *
 * The dock renders the control and owns where it sits; the HOST owns whether a pane
 * has one at all, what closing it does, and every word describing it — the dock has
 * no idea what kind of pane it is closing or why that one may be closed while its
 * neighbours may not. Supplied as one object so a half-wired control (an action with
 * no accessible name, a name with no action) cannot be expressed.
 */
export interface DockPaneCloseAction {
  /** Performs the close. The dock never guesses what closing means. */
  onClose: () => void;
  /** Accessible name for the control, in the host's own words. */
  label: string;
  /** Status-bar hover-hint explaining what closing this pane does. */
  hint: string;
}

/**
 * Identifier of a single dockable panel instance.
 *
 * An opaque `string`. WHICH ids exist is the host's business — the dock never reads
 * one, never parses one and never compares one against a name it knows; it groups,
 * moves and sizes them as tokens. The product's own ids live in
 * `modules/workstation/panes`.
 */
export type PanelId = string;

/**
 * The dock engine's behaviour knobs. Every one arrives as a number so the engine holds
 * no policy of its own: the host authors them (`modules/workstation/config.yaml`) and hands them
 * over as `tuning`, and the engine falls back to {@link DOCK_TUNING} when it is run on
 * its own.
 */
export interface DockTuning {
  /**
   * Smallest share of its split a pane may hold. The seam drag refuses to shrink a
   * pane past it and every structural change is held to the same line, so a run of
   * nested drops cannot squeeze a pane to a sliver.
   */
  floor: number;
  /**
   * How far (px) inside a new drop zone the pointer must be before the held pane hops
   * into it. A hop is immediate, so this margin is the only thing between the reader
   * and an arrangement that flaps: a pointer sitting exactly on a boundary would
   * resolve to one side, then the other, then back.
   */
  slack: number;
  /** Width (px) of the band along the dock's outer edges that docks against the root. */
  edge: number;
  /** Window (ms) within which a second press on a pane header counts as a double press. */
  double: number;
  /** How long (ms) a settled arrangement waits before it is announced through `onLayout`. */
  announce: number;
  /**
   * How close (px) a dragged seam must come to a set position before it snaps there: the
   * quarters and thirds of its split ({@link DockTuning.snapShares}) and each neighbour's
   * default and minimum size. `0` turns snapping off.
   */
  snap: number;
  /** Shares of a split a seam snaps to, as fractions of the split's length. */
  snapShares: number[];
  /**
   * How long (ms) a pane's note waits before it is drawn. The pane's body states the failure
   * the moment it happens; the note (where to go from here) is the second thing said, and two
   * things arriving in one frame are read as one. Long enough that a pane which reloads by
   * itself never flashes a note up and takes it away again.
   */
  noteDelay: number;
  /** Pointer travel (px) before a press on a header, a rail or a seam turns into a drag. */
  dragThreshold: number;
  /** Share of the dock a pane dropped on an outer edge takes, as a fraction of its length. */
  outerEdgeShare: number;
  /** How long (ms) a seam bar stays brightened after it snaps. */
  snapFlash: number;
}

/**
 * Every word the dock puts on screen, supplied by the host.
 *
 * The dock resolves no copy and knows no locale: it is a layer, and a layer that reads a
 * strings file has a second way into the product beside its props. The host owns these
 * seven lines the way it owns a pane's title, and there is no default — a dock mounted
 * without them would label its controls in a language the host never chose.
 */
export interface DockCopy {
  /** Dwell line on a pane header, which also states what a double-press does. */
  dragToMoveHint: string;
  /** Accessible name of a pane's minify control. */
  minifyPane: string;
  /** Dwell line on the minify control. */
  minifyPaneHint: string;
  /** Accessible name of the control that brings a minified pane back. */
  restorePane: string;
  /** Dwell line on that control. */
  restorePaneHint: string;
  /** Dwell line on a minified pane's rail, which is both restorable and draggable. */
  railHint: string;
}

/**
 * The engine's own values for {@link DockTuning} — what it runs on when the host hands
 * it no `tuning`. The product's authored numbers live in `modules/workstation/config.yaml`.
 */
export const DOCK_TUNING: DockTuning = {
  floor: 0.06,
  slack: 6,
  edge: 24,
  double: 350,
  announce: 400,
  snap: 8,
  snapShares: [1 / 4, 1 / 3, 1 / 2, 2 / 3, 3 / 4],
  noteDelay: 2_000,
  dragThreshold: 4,
  outerEdgeShare: 0.25,
  snapFlash: 360,
};

/**
 * A drop region relative to a pane. `center` exists only as the shared vocabulary
 * for {@link DockPanelDescriptor}-agnostic geometry; there is NO centre/tabify drop
 * (one pane per leaf), so a drop only ever resolves to one of the four EDGES, each
 * splitting the target on that side into a new single-pane leaf.
 */
export type DropPosition = "center" | "left" | "right" | "top" | "bottom";

/**
 * One of the four edges a split-drop can land on (never the centre).
 */
export type DropEdge = Exclude<DropPosition, "center">;

/**
 * A resolved place a dragged pane can land, resolved by the drag hit-test and
 * applied by the layout model. Three kinds, in hit-test priority order:
 *  - `rail`  — a drop onto a COLLAPSED leaf (a rail): the rail is restored and the
 *    dragged pane docked beside it, so a collapsed pane is a first-class drop target
 *    and can never bury the dropped pane;
 *  - `leaf`  — an EDGE split off an expanded in-tree pane (one of four sides — never
 *    a centre/tabify, which does not exist);
 *  - `edge`  — a drop onto one of the dock's OUTER edges: the whole split tree is
 *    split on that side, docking the pane to the far edge in one gesture.
 */
export type DockDropTarget =
  | { kind: "leaf"; leafId: string; position: DropEdge }
  | { kind: "rail"; leafId: string }
  | { kind: "edge"; edge: DropEdge };

/**
 * Orientation of a {@link DockSplit}: `"row"` lays children out horizontally
 * (left→right), `"col"` vertically (top→bottom).
 */
export type SplitDirection = "row" | "col";

/**
 * A dock group: one rectangular area holding EXACTLY ONE panel. There is no tab
 * stacking — panes never share an area — so a leaf is one pane's slot.
 *
 * A leaf carries no geometry — its on-screen rectangle is measured from the DOM
 * slot that renders it. `panels` is a single-element array (kept an array only for
 * a serialization-stable shape and the transient empty `[]` that {@link normalize}
 * collapses away); `activePanel` mirrors that one panel.
 *
 * A collapsed (minified) pane keeps its leaf IN PLACE, flagged
 * {@link DockLeaf.collapsed}; it renders as a rail there rather than leaving the
 * tree, so restore returns it to the exact slot.
 */
export interface DockLeaf {
  /** Discriminant marking this node as a leaf. */
  kind: "leaf";
  /** Stable unique id of this leaf (drop target key + React key). */
  id: string;
  /** The single panel this leaf holds (a one-element array, or empty transiently). */
  panels: PanelId[];
  /** The panel shown; equals the single entry of {@link DockLeaf.panels}. */
  activePanel: PanelId;
  /**
   * When `true` the pane is MINIFIED in place: the leaf keeps its exact position and
   * split fraction but renders as a thin vertical rail, and its siblings reflow into
   * the freed space. Restoring (clearing the flag) returns it to the identical place
   * and size. Absent/`false` means a normal expanded pane.
   */
  collapsed?: boolean;
  /**
   * This node's own size fraction WITHIN ITS PARENT split — its share of the parent's
   * length along the parent's {@link DockSplit.direction}. See {@link DockSplit.children}
   * for the invariant (a split's children's `size`s sum to ~1). Absent only on the tree
   * ROOT, which has no parent and therefore no fraction of one.
   */
  size?: number;
}

/**
 * A split container: an ordered set of child nodes laid out along one axis, each child
 * carrying its OWN size fraction in its `size` field (no parallel array).
 *
 * Splits nest arbitrarily deep and hold any number of children, so the layout is an
 * unbounded matrix of areas. Each child's `size` is its fraction of this split's length
 * along {@link DockSplit.direction}; a split's children's `size`s always sum to ~1 (kept
 * normalized by the model).
 */
export interface DockSplit {
  /** Discriminant marking this node as a split. */
  kind: "split";
  /** Stable unique id of this split (resize target key + React key). */
  id: string;
  /** Axis the children are arranged along. */
  direction: SplitDirection;
  /** Child nodes in visual order, each carrying its own `size`. */
  children: DockNode[];
  /**
   * This split's own size fraction WITHIN ITS PARENT split (see {@link DockLeaf.size}).
   * Absent only on the tree ROOT.
   */
  size?: number;
}

/**
 * Any node in the layout tree: a {@link DockSplit} or a {@link DockLeaf}. Both carry an
 * optional `size` — a node's fraction of its parent split — absent only on the root.
 */
export type DockNode = DockSplit | DockLeaf;

/**
 * Smallest share each child of a split may hold. A number is one floor for every child
 * everywhere; a function is asked, per split, for one floor per child in child order —
 * which is how a pane's own {@link DockPanelDescriptor.min} reaches the pure model,
 * already converted from pixels against that split's measured length.
 */
export type DockFloor = number | ((split: DockSplit) => number[]);

/**
 * The persisted, serializable dock layout — just its root node.
 *
 * A thin wrapper (rather than a bare {@link DockNode}) so future top-level concerns
 * (e.g. a registry of torn-off windows) can be added without changing every call
 * site. Minified panes are NOT removed from the tree — they stay as
 * {@link DockLeaf}s flagged {@link DockLeaf.collapsed}, so position and size survive
 * collapse and restore.
 */
export interface DockState {
  /** Root of the layout tree. */
  root: DockNode;
}

/**
 * What produced an announced arrangement.
 *
 * `user` is a gesture — a seam dragged, a pane dropped, minified or restored. `seed`
 * is everything the dock did to itself: taking the arrangement the host handed it,
 * reconciling the tree against the panes now present, re-applying a pane's floor
 * after a measurement, and going back to the defaults on a reset.
 *
 * The distinction exists because the host PERSISTS what it is told. A seed announced
 * as a change is written straight back over the row it came from, so an arrangement
 * handed in for one mode while another mode's row was still the one in the slice
 * overwrote the reader's saved layout with the shipped default.
 */
export type DockSource = "seed" | "user";

/**
 * A measured on-screen rectangle of a leaf slot, expressed relative to the dock
 * root's top-left in CSS pixels. Drives absolute positioning of content boxes.
 */
export interface Rect {
  /** Offset from the dock root's top edge, in pixels. */
  top: number;
  /** Offset from the dock root's left edge, in pixels. */
  left: number;
  /** Slot width in pixels. */
  width: number;
  /** Slot height in pixels. */
  height: number;
}

/**
 * Host-supplied description of one panel's chrome and content.
 *
 * The dock owns geometry and stacking; the host owns what a panel *is*. The dock
 * renders exactly one iframe-stable content box per descriptor and mounts
 * {@link DockPanelDescriptor.content} into it once, keeping React identity for
 * the panel's lifetime so an embedded iframe never reloads.
 */
export interface DockPanelDescriptor {
  /** Panel id this descriptor provides content for. */
  id: PanelId;
  /**
   * The pane header's line of text, as SEPARATE facts — the pane's name, and whatever
   * else identifies what is in it. The header punctuates them; a descriptor never
   * does. Surfaces that can only show a flat string — a minified pane's rail — join them
   * with the same separator.
   */
  title: PaneHeaderSegment[];
  /**
   * Optional status-bar hover-hint describing WHAT THIS PANE CONTAINS (e.g. "the
   * studies queued for reading"). The dock forwards it verbatim to the pane
   * header's title hover-hint; it stores no copy itself. The host — which alone
   * knows what content it mounted into the pane — supplies this from its own
   * `strings.yaml`, keeping the dock and its tab/header impersonal.
   */
  hint?: string;
  /** Panel body mounted once and positioned by the dock. */
  content: ReactNode;
  /**
   * Optional actions rendered in a right-aligned row at the FAR END of the pane
   * header (after the title). A generic slot — the dock attaches no
   * meaning to it and only stops pointer events from starting a panel drag, so the
   * host can drop in per-pane header controls (e.g. the reload icon, with a pop-out
   * icon beside it). Rendered on every pane's own header (one pane per leaf).
   */
  actions?: ReactNode;
  /**
   * Optional close capability. When present the header shows a close control as the
   * LAST thing in its action row, past the pane's own controls and the dock's minify
   * button, so the one irreversible affordance is the furthest from the reader's
   * reach. Absent — the default — the pane simply cannot be closed from its header,
   * which is what every pane that must always be on screen relies on.
   */
  close?: DockPaneCloseAction;
  /**
   * Whether the pane may be MINIFIED to a rail right now. Defaults to `true`; an explicit
   * `false` withholds the minify control entirely.
   */
  minifiable?: boolean;
  /**
   * Whether the pane can be picked up and moved. `false` ignores a
   * drag on the header and on the collapsed rail; the split handles still resize the
   * pane. Absent means movable. A {@link DockPanelDescriptor.pinned} pane is never
   * movable whatever this says.
   */
  movable?: boolean;
  /**
   * The pane is FIXED IN PLACE. A root edge names the side it is fixed to and closes
   * that side's outer-edge drop band; `true` fixes it where the tree already puts it and
   * closes no band. Either way the pane cannot be picked up, no drop may land on its leaf
   * and no drop may split it — so nothing takes its place and nothing pushes it out of
   * it. It stays minifiable, closable, and resizable by its seams.
   *
   * A FULLY GENERIC CAPABILITY: the dock never asks which pane this is or why a host
   * fixed it. WHICH pane is pinned, and to which edge, is the host's own rule.
   */
  pinned?: DropEdge | boolean;
  /**
   * The mark drawn before the pane's name — on its header and on its collapsed rail — while {@link DockPanelDescriptor.pinned} is set. The dock
   * holds no glyph of its own, so a pinned pane with no mark simply shows nothing there.
   * Ignored on a pane that is not pinned.
   */
  pin?: ReactNode;
  /**
   * Whether this pane may GROW to fill spare width. Defaults to `true`. `false` keeps
   * the pane at its own width and never balloons it — only the other panes absorb
   * freed space. A pane that cannot fill always holds its size fraction.
   */
  fills?: boolean;
  /**
   * Smallest WIDTH in px this pane may be squeezed to, below which its content stops
   * being readable. The engine's `floor` is the share any pane may be dragged to; this
   * raises that line for one pane, converted to a share of the split it sits in against
   * that split's measured length. It applies to ROW splits only — it is a width, and a
   * column seam moves height. Absent, the pane holds only the engine's floor.
   */
  min?: number;
  /**
   * Smallest HEIGHT in px this pane may be squeezed to: its own chrome (header, toolbar, footer)
   * and a few lines of body. The same rule as {@link min}, for COLUMN splits: a pane opening
   * above or below it takes its room from the neighbours that can give it. Absent, the pane
   * holds only the engine's floor.
   */
  minHeight?: number;
  /**
   * Whether this pane's body should PULSE — a slow, low-contrast breathing glow
   * drawn just inside its content edges to mark the pane as the current target of
   * some host-owned activity. A fully generic affordance: the dock attaches no
   * meaning to it and never names the reason a host would raise it. Off by default.
   * The glow rides its own `pointer-events: none` overlay, so it can never block the
   * pane's mouse/keyboard input nor collide with the pane content's own
   * border/background states.
   */
  pulsing?: boolean;
  /**
   * Whether this pane holds NOTHING TO DO right now, and its CONTENT should recede by
   * the product's one inert amount (`--paneInertOpacity`). The content is everything the
   * host put in the pane, its own footer included; the pane's HEADER is unaffected,
   * being the dock's chrome — the handle the pane is dragged, minified and closed by,
   * which stays available whatever state the content is in. A fully generic affordance:
   * the dock attaches no meaning to it and never asks WHY a host raised it; which pane
   * is inert, and when, is the host's own business rule. Off by default.
   *
   * The content also stops ANSWERING the pointer: no hover, no focus, no press reaches
   * anything inside it, because a dimmed control that still lights up offers an action
   * that is not available. The header keeps working, so the pane can still be moved,
   * minified, popped out and closed.
   */
  inert?: boolean;
  /**
   * A note pointing the reader at this pane's own header controls, drawn over the top of
   * the pane's content with a drawn arrow reaching up to them — and, while it is set, the
   * control row is held VISIBLE instead of appearing on hover.
   *
   * WHY THE DOCK OWNS IT rather than whatever failed inside the pane: the thing the note
   * points at is the dock's own chrome. A pane's content cannot draw an arrow to a control
   * it does not render, cannot know where that control is at this pane's width, and cannot
   * un-hide a row whose hover rule lives in the dock's stylesheet. So the host says WHEN
   * and WHAT IT SAYS; the dock says where the arrow goes.
   *
   * A fully generic affordance: the dock attaches no meaning to it and never asks why a
   * host raised it. Absent means no note and the usual hover-revealed controls.
   */
  note?: string;
  /**
   * Whether this pane's CONTENT is put out of reach: blurred behind a veil that also
   * swallows the pointer. The header is untouched — it is the dock's own chrome, the
   * handle the pane is dragged, minified and closed by, and a reader must never be shut
   * inside a pane they cannot move or put back.
   *
   * A FULLY GENERIC AFFORDANCE. The dock attaches no meaning to it and never asks why a
   * host raised it: whether a pane should be closed off is the business rule of whichever
   * module is showing something in it. The host says when; the dock draws it. Off by
   * default.
   */
  blur?: boolean;
  /**
   * What the veil's card says while {@link DockPanelDescriptor.blur} is set: a title naming why
   * the pane is out of reach, an optional body, an optional warning, up to two actions and an
   * optional glyph (`PaneVeilNotice`).
   * Owned by the host, which holds the copy. Ignored when the pane is not blurred.
   */
  notice?: PaneVeilNotice;
  /**
   * Whether the pane asks the reader to look at it. While the pane is minified its rail's
   * background pulses; an open pane shows nothing. The host decides when and clears it;
   * absent means no request.
   */
  attention?: boolean;
  /**
   * The colour of the pulse glow, supplied by the consumer as any CSS colour (a
   * literal or a `var(--…)` reference). Sets the `--panePulseColor` hook the overlay
   * reads; when omitted the overlay falls back to a neutral tint. The dock holds no
   * palette of its own — all hue lives at the call site — so this stays impersonal.
   */
  pulseColor?: string;
  /**
   * Whether the pane's content lives elsewhere right now (another window). The dock minifies the
   * pane to its rail when it goes away and restores it when it comes back, as the reader's own
   * minify and restore would; while it stays away the reader may still restore or minify it. The
   * host decides what "away" is; the dock asks nothing about it. Off by default.
   */
  away?: boolean;
  /**
   * Held minified by the host for now (a narrow window shows one pane open and the rest as
   * strips). Acts like {@link DockPanelDescriptor.away}: the dock folds the pane when the flag
   * rises and restores it when it drops, and the fold is shown, never saved.
   */
  folded?: boolean;
  /**
   * Which chrome the pane wears. `pane` (default) draws the pane chrome layer: a header with
   * the title and the pane controls, then the body. `none` leaves the box bare: the content
   * fills it whole and places any controls itself (see `usePaneControls` in the host).
   */
  chrome?: "pane" | "none";
  /**
   * A look of the chrome, opaque to the dock (e.g. `flush`: no tile, no inner padding). The
   * dock only publishes it as `data-variant` on the box; the chrome stylesheet reads it.
   */
  variant?: string;
  /**
   * A theme the pane shows its whole box in (header and body), apart from the page's: a theme
   * name of the app's stylesheet, published as `data-theme` on the box so every design token
   * resolves from that theme inside it. Opaque to the dock, which never asks what it names;
   * absent, the pane follows the page's theme.
   */
  theme?: string;
  /** Whether the pane holds the keyboard focus; published as `data-focused`. */
  focused?: boolean;
  /**
   * Whether the pane wears its outline ring (`data-highlighted`): the host decides when, e.g.
   * while the reader points at the pane elsewhere or a spoken command moved the focus to it.
   */
  highlighted?: boolean;
}

/**
 * A one-off order from the host, carried out as the reader's own gesture would be (a rail button,
 * a keyboard or spoken command). Acted on once per new `nonce`.
 *
 * - `collapse` minifies the pane to its rail; `expand` restores it.
 * - `move` docks the pane on `edge` of the pane `besidePanelId`, or of the whole dock without it.
 * - `swap` exchanges the places of two panes.
 * - `resize` sets the pane's share of its split along `axis` (the nearest split when absent) to
 *   `share`, or changes it by `delta` (a fraction of the split, negative shrinks).
 * - `maximize` minifies every other pane; `expandAll` restores every minified pane.
 */
export type DockCommand = {
  /** Any value that changes per order; the same nonce is never acted on twice. */
  nonce: number;
} & (
  | { kind: "collapse" | "expand"; panelId: PanelId }
  | {
      kind: "move";
      panelId: PanelId;
      edge: DropEdge;
      besidePanelId?: PanelId;
    }
  | { kind: "swap"; panelId: PanelId; otherPanelId: PanelId }
  | {
      kind: "resize";
      panelId: PanelId;
      axis?: SplitDirection;
      share?: number;
      delta?: number;
    }
  | { kind: "maximize"; panelId: PanelId }
  | { kind: "expandAll" }
);

/** A {@link DockCommand} as the host orders it, before it gets its nonce. */
export type DockOrder = WithoutNonce<DockCommand>;

/** Each member of a union without its `nonce`. */
type WithoutNonce<Command> = Command extends unknown
  ? Omit<Command, "nonce">
  : never;
