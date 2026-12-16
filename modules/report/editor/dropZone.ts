/**
 * Frames dragged from a viewer onto the report.
 *
 * While a drag carrying the frame MIME type (`KEY_IMAGE_DRAG_MIME`) is over the editor, a line
 * marks the boundary between blocks where the image would land; on drop the extension asks for the
 * capture (`onDropFrame`) with that position. The position of every capture in flight is kept here and
 * moved along with later edits, so the image lands where it was dropped even if the text above
 * changed meanwhile. Over a read-only report the drop is refused (`dropEffect = none`).
 */
import { Extension } from "@tiptap/core";
import { Plugin, PluginKey, type EditorState } from "@tiptap/pm/state";
import { Decoration, DecorationSet, type EditorView } from "@tiptap/pm/view";
import { blockBoundaryNear } from "@/modules/report/editor/keyImageRules";
import {
  KEY_IMAGE_DRAG_MIME,
  type KeyImageViewportRef,
} from "@/modules/keyimage/types";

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
 * The block boundary under the pointer.
 *
 * @param view - Editor view.
 * @param event - The drag event.
 * @returns The boundary, or `null` outside the document.
 */
const boundaryAt = (view: EditorView, event: DragEvent): number | null => {
  const hit = view.posAtCoords({ left: event.clientX, top: event.clientY });
  return hit ? blockBoundaryNear(view.state.doc, hit.pos) : null;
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
                () => {
                  const line = document.createElement("div");
                  line.className = options.indicatorClassName;
                  line.setAttribute("aria-hidden", "true");
                  return line;
                },
                { side: -1, key: "dropIndicator" },
              ),
            ]);
          },
          handleDOMEvents: {
            dragover: (view, event) => {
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
              if (!carriesFrame(event)) return false;
              const related = event.relatedTarget as Node | null;
              if (related && view.dom.contains(related)) return false;
              setMeta(view, { indicator: null });
              return false;
            },
            drop: (view, event) => {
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
