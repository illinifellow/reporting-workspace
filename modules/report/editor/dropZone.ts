/**
 * Frames dragged from a viewer onto the report, and key images moved inside it.
 *
 * While a drag carrying the frame MIME type (`KEY_IMAGE_DRAG_MIME`) is over the editor, or a key
 * image of the report is carried by the pointer (`followKeyImagePointer`, outside the browser's drag
 * and drop), a line marks the boundary between top-level blocks where the image would land: before
 * or after the block under the pointer, by the half of it the pointer is in (`dropBoundaryAt`),
 * never inside a block. On a frame's drop the extension asks for the capture (`onDropFrame`) with
 * that position; on a key image's release it moves the node (image and caption) there
 * (`moveTopBlock`). The position of every capture in flight is kept here and
 * moved along with later edits, so the image lands where it was dropped even if the text above
 * changed meanwhile. Over a read-only report the drop is refused (`dropEffect = none`).
 */
import { Extension } from "@tiptap/core";
import {
  NodeSelection,
  Plugin,
  PluginKey,
  type EditorState,
} from "@tiptap/pm/state";
import { Decoration, DecorationSet, type EditorView } from "@tiptap/pm/view";
import {
  KEY_IMAGE_NODE,
  dropBoundaryAt,
  moveTopBlock,
  topBlockAt,
} from "@/modules/report/editor/keyImageRules";
import {
  KEY_IMAGE_DRAG_MIME,
  type KeyImageViewportRef,
} from "@/modules/keyimage/types";

/** A point on screen, as a drag or pointer event carries it. */
type PointerPoint = Pick<MouseEvent, "clientX" | "clientY">;

/** State of the drop zone. */
interface DropZoneState {
  /** Boundary under the dragged frame, or `null`. */
  indicator: number | null;
  /** Positions of drops awaiting their capture, by request id. */
  pending: Record<string, number>;
}

/** Meta a transaction carries to change the drop zone. */
type DropZoneMeta =
  | { indicator: number | null }
  | { pending: { requestId: string; pos: number } }
  | { settled: string };

/** Key of the drop zone plugin. */
export const DROP_ZONE_KEY = new PluginKey<DropZoneState>("dropZone");

/** Options of {@link DropZone}. */
export interface DropZoneOptions {
  /** Class of the indicator line. */
  indicatorClassName: string;
  /** Whether the report accepts a frame now. */
  canDrop: () => boolean;
  /** A frame was dropped at `pos`: request its capture with this id. */
  onDropFrame: (
    requestId: string,
    pos: number,
    viewport: KeyImageViewportRef | undefined,
  ) => void;
  /** Makes a request id. */
  createRequestId: () => string;
}

/**
 * @param event - A drag event.
 * @returns Whether it carries a viewer frame.
 */
const carriesFrame = (event: DragEvent): boolean =>
  Boolean(event.dataTransfer?.types.includes(KEY_IMAGE_DRAG_MIME));

/**
 * The top-level boundary under the pointer: before the block under it while the pointer is in the
 * block's upper half, after it in the lower half.
 *
 * @param view - Editor view.
 * @param event - The drag event.
 * @returns The boundary, or `null` outside the document.
 */
const boundaryAt = (view: EditorView, event: PointerPoint): number | null => {
  const hit = view.posAtCoords({ left: event.clientX, top: event.clientY });
  if (!hit) return null;
  const { doc } = view.state;
  const pos = hit.inside >= 0 ? hit.inside : hit.pos;
  const block = topBlockAt(doc, pos);
  const dom = block ? view.nodeDOM(block.start) : null;
  const rect = dom instanceof HTMLElement ? dom.getBoundingClientRect() : null;
  return dropBoundaryAt(
    doc,
    pos,
    rect ? event.clientY > rect.top + rect.height / 2 : false,
  );
};

/**
 * The middle of the gap at a top-level boundary, from the boxes of the blocks on its two sides (at
 * either end of the document: half the lone neighbour's own margin past its edge).
 *
 * @param view - Editor view.
 * @param boundary - Position at depth 0.
 * @returns Offset of the gap's middle from the top of the editor's root element, in pixels.
 */
const gapMiddleAt = (view: EditorView, boundary: number): number => {
  const { doc } = view.state;
  const $boundary = doc.resolve(boundary);
  const before = $boundary.nodeBefore
    ? view.nodeDOM(boundary - $boundary.nodeBefore.nodeSize)
    : null;
  const after = $boundary.nodeAfter ? view.nodeDOM(boundary) : null;
  const above = before instanceof HTMLElement ? before : null;
  const below = after instanceof HTMLElement ? after : null;
  const rootTop = view.dom.getBoundingClientRect().top;
  if (above && below)
    return (
      (above.getBoundingClientRect().bottom +
        below.getBoundingClientRect().top) /
        2 -
      rootTop
    );
  if (below)
    return (
      below.getBoundingClientRect().top -
      parseFloat(getComputedStyle(below).marginTop) / 2 -
      rootTop
    );
  if (above)
    return (
      above.getBoundingClientRect().bottom +
      parseFloat(getComputedStyle(above).marginBottom) / 2 -
      rootTop
    );
  return 0;
};

/**
 * The key image being dragged inside the report: ProseMirror moves a dragged node and selects it at
 * the drag's start.
 *
 * @param state - Editor state.
 * @param moving - Whether the drag moves content of this editor.
 * @returns The image's start, or `null` when no key image is dragged.
 */
const draggedKeyImage = (
  state: EditorState,
  moving: boolean,
): number | null => {
  const { selection } = state;
  return moving &&
    selection instanceof NodeSelection &&
    selection.node.type.name === KEY_IMAGE_NODE &&
    selection.$from.depth === 0
    ? selection.from
    : null;
};

/**
 * Where a dragged key image would land, or `null` where it would stay in place.
 *
 * @param view - Editor view.
 * @param event - The drag event.
 * @param from - The image's start.
 * @returns The boundary.
 */
const moveTargetAt = (
  view: EditorView,
  event: PointerPoint,
  from: number,
): number | null => {
  const boundary = boundaryAt(view, event);
  const end = from + (view.state.doc.nodeAt(from)?.nodeSize ?? 0);
  return boundary === null || boundary === from || boundary === end
    ? null
    : boundary;
};

/**
 * Reads the mapped position of a pending drop.
 *
 * @param state - Editor state.
 * @param requestId - Capture request id.
 * @returns The position, or `null` when unknown.
 */
export const pendingDropPos = (
  state: EditorState,
  requestId: string,
): number | null => DROP_ZONE_KEY.getState(state)?.pending[requestId] ?? null;

/** How far the pointer travels from the press before a press on a key image becomes a move. */
const MOVE_THRESHOLD_PX = 4;

/**
 * Moves a key image (image and caption) by the pointer, outside the browser's drag and drop: from a
 * press on its frame the pointer is followed on the window, the drop line shows the top-level
 * boundary it would land on, and the release moves it there. A press that never travels is a click.
 * Escape or a cancelled pointer ends it without a move.
 *
 * @param view - Editor view.
 * @param from - The key image's position.
 * @param press - The press on the frame.
 */
export const followKeyImagePointer = (
  view: EditorView,
  from: number,
  press: PointerPoint,
): void => {
  // The pressed image is selected at once, so its ring shows from the press, not only after a move.
  if (!(
    view.state.selection instanceof NodeSelection &&
    view.state.selection.from === from
  ))
    view.dispatch(
      view.state.tr.setSelection(NodeSelection.create(view.state.doc, from)),
    );
  let moving = false;
  let target: number | null = null;
  const showLine = (indicator: number | null) => {
    if ((DROP_ZONE_KEY.getState(view.state)?.indicator ?? null) !== indicator)
      view.dispatch(view.state.tr.setMeta(DROP_ZONE_KEY, { indicator }));
  };
  const stop = () => {
    window.removeEventListener("pointermove", move);
    window.removeEventListener("pointerup", release);
    window.removeEventListener("pointercancel", stop);
    window.removeEventListener("keydown", escape);
    document.documentElement.removeAttribute("data-moving-block");
    showLine(null);
  };
  const move = (event: PointerEvent) => {
    if (
      !moving &&
      Math.hypot(event.clientX - press.clientX, event.clientY - press.clientY) <
        MOVE_THRESHOLD_PX
    )
      return;
    moving = true;
    document.documentElement.setAttribute("data-moving-block", "");
    target = view.editable ? moveTargetAt(view, event, from) : null;
    showLine(target);
  };
  const release = () => {
    const destination = moving ? target : null;
    stop();
    const tr =
      destination === null ? null : moveTopBlock(view.state, from, destination);
    if (tr) view.dispatch(tr.scrollIntoView());
  };
  const escape = (event: KeyboardEvent) => {
    if (event.key === "Escape") stop();
  };
  window.addEventListener("pointermove", move);
  window.addEventListener("pointerup", release);
  window.addEventListener("pointercancel", stop);
  window.addEventListener("keydown", escape);
};

/** The extension. */
export const DropZone = Extension.create<DropZoneOptions>({
  name: "dropZone",
  addOptions: () => ({
    indicatorClassName: "",
    canDrop: () => false,
    onDropFrame: () => {},
    createRequestId: () => "",
  }),
  addProseMirrorPlugins() {
    const options = this.options;
    const setMeta = (view: EditorView, meta: DropZoneMeta) =>
      view.dispatch(view.state.tr.setMeta(DROP_ZONE_KEY, meta));
    return [
      new Plugin<DropZoneState>({
        key: DROP_ZONE_KEY,
        state: {
          init: () => ({ indicator: null, pending: {} }),
          apply: (tr, value) => {
            const meta = tr.getMeta(DROP_ZONE_KEY) as DropZoneMeta | undefined;
            const pending = Object.fromEntries(
              Object.entries(value.pending).map(([id, pos]) => [
                id,
                tr.mapping.map(pos),
              ]),
            );
            let indicator =
              value.indicator === null ? null : tr.mapping.map(value.indicator);
            if (meta && "indicator" in meta) indicator = meta.indicator;
            if (meta && "pending" in meta)
              pending[meta.pending.requestId] = meta.pending.pos;
            if (meta && "settled" in meta) delete pending[meta.settled];
            return { indicator, pending };
          },
        },
        props: {
          decorations: (state) => {
            const indicator = DROP_ZONE_KEY.getState(state)?.indicator;
            if (indicator === null || indicator === undefined) return null;
            return DecorationSet.create(state.doc, [
              Decoration.widget(
                indicator,
                (view) => {
                  const line = document.createElement("div");
                  line.className = options.indicatorClassName;
                  line.setAttribute("aria-hidden", "true");
                  line.style.setProperty(
                    "--dropLineTop",
                    `${gapMiddleAt(view, indicator)}px`,
                  );
                  return line;
                },
                { side: -1, key: `dropIndicator:${indicator}` },
              ),
            ]);
          },
          handleDOMEvents: {
            dragover: (view, event) => {
              const image = draggedKeyImage(
                view.state,
                Boolean(view.dragging?.move),
              );
              if (image !== null && !carriesFrame(event)) {
                event.preventDefault();
                if (event.dataTransfer) event.dataTransfer.dropEffect = "move";
                const target = options.canDrop()
                  ? moveTargetAt(view, event, image)
                  : null;
                if (DROP_ZONE_KEY.getState(view.state)?.indicator !== target)
                  setMeta(view, { indicator: target });
                return true;
              }
              if (!carriesFrame(event)) return false;
              event.preventDefault();
              if (!options.canDrop()) {
                if (event.dataTransfer) event.dataTransfer.dropEffect = "none";
                return true;
              }
              if (event.dataTransfer) event.dataTransfer.dropEffect = "copy";
              const boundary = boundaryAt(view, event);
              if (DROP_ZONE_KEY.getState(view.state)?.indicator !== boundary)
                setMeta(view, { indicator: boundary });
              return true;
            },
            dragleave: (view, event) => {
              if (
                !carriesFrame(event) &&
                draggedKeyImage(view.state, Boolean(view.dragging?.move)) ===
                  null
              )
                return false;
              const related = event.relatedTarget as Node | null;
              if (related && view.dom.contains(related)) return false;
              setMeta(view, { indicator: null });
              return false;
            },
            // A key image dropped inside the report moves to the boundary the line showed. The move
            // runs here, before ProseMirror's own drop: the viewer's drag-and-drop backend cancels
            // every drop carrying HTML in a window capture listener, and ProseMirror skips its drop
            // (and `handleDrop`) for a cancelled event.
            drop: (view, event) => {
              const image = draggedKeyImage(
                view.state,
                Boolean(view.dragging?.move),
              );
              if (image !== null && !carriesFrame(event)) {
                event.preventDefault();
                const target = options.canDrop()
                  ? moveTargetAt(view, event, image)
                  : null;
                setMeta(view, { indicator: null });
                view.dragging = null;
                const tr =
                  target === null
                    ? null
                    : moveTopBlock(view.state, image, target);
                if (tr) view.dispatch(tr);
                return true;
              }
              if (!carriesFrame(event)) return false;
              event.preventDefault();
              const boundary = boundaryAt(view, event);
              setMeta(view, { indicator: null });
              if (!options.canDrop() || boundary === null) return true;
              let viewport: KeyImageViewportRef | undefined;
              try {
                const raw = event.dataTransfer?.getData(KEY_IMAGE_DRAG_MIME);
                const parsed = raw ? (JSON.parse(raw) as unknown) : null;
                if (
                  parsed &&
                  typeof parsed === "object" &&
                  typeof (parsed as KeyImageViewportRef).instanceId ===
                    "string" &&
                  typeof (parsed as KeyImageViewportRef).viewportId === "string"
                )
                  viewport = {
                    instanceId: (parsed as KeyImageViewportRef).instanceId,
                    viewportId: (parsed as KeyImageViewportRef).viewportId,
                  };
              } catch {
                // The viewport is optional: without it the active viewport is captured.
                viewport = undefined;
              }
              const requestId = options.createRequestId();
              setMeta(view, { pending: { requestId, pos: boundary } });
              options.onDropFrame(requestId, boundary, viewport);
              return true;
            },
            dragend: (view) => {
              if (
                (DROP_ZONE_KEY.getState(view.state)?.indicator ?? null) !== null
              )
                setMeta(view, { indicator: null });
              return false;
            },
          },
        },
      }),
    ];
  },
});

/**
 * Forgets a pending drop (its capture arrived or failed).
 *
 * @param view - Editor view.
 * @param requestId - Capture request id.
 */
export const settleDrop = (view: EditorView, requestId: string): void => {
  view.dispatch(view.state.tr.setMeta(DROP_ZONE_KEY, { settled: requestId }));
};
