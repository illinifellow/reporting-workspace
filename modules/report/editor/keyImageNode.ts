/**
 * The key image and caption nodes of the report editor.
 *
 * `keyImage { attrs: { id } }` is a top-level block holding exactly one `caption` (inline text, so it
 * can be formatted and edited like any text). The document holds only the id: the pixels are a
 * stored file the editor shows by URL (`report.data.keyImageUrls`). The block moves by the pointer
 * from its frame (`followKeyImagePointer`), is selectable as a whole, and guarded by the rules of
 * `keyImageRules`: Alt+↑ / Alt+↓ move it,
 * Backspace or Delete beside it select it first and remove it on the second press.
 */
import { Extension, Node, mergeAttributes } from "@tiptap/core";
import { Plugin, PluginKey } from "@tiptap/pm/state";
import { ReactNodeViewRenderer, type ReactNodeViewProps } from "@tiptap/react";
import type { ComponentType } from "react";
import {
  CAPTION_NODE,
  KEY_IMAGE_NODE,
  dropRepeatedKeyImages,
  leaveKeyImage,
  moveKeyImage,
  selectKeyImageBeforeDeleting,
} from "@/modules/report/editor/keyImageRules";

/** The caption node: the text under a key image. */
export const Caption = Node.create({
  name: CAPTION_NODE,
  content: "inline*",
  marks: "_",
  defining: true,
  isolating: true,
  parseHTML: () => [{ tag: "figcaption" }],
  renderHTML: ({ HTMLAttributes }) => ["figcaption", HTMLAttributes, 0],
});

/** Options of {@link KeyImage}. */
export interface KeyImageOptions {
  /** The React node view (image, handle, remove button, caption slot). */
  view: ComponentType<ReactNodeViewProps> | null;
}

/**
 * Keeps every key image unique and whole: Enter on an image or in its caption leaves the image
 * instead of splitting it, and any repeated id is removed after each change. Runs before the list and
 * paragraph Enter handlers (high priority); an extension, so the schema's block order stays as is.
 */
const KeyImageGuard = Extension.create({
  name: "keyImageGuard",
  priority: 1000,
  addKeyboardShortcuts() {
    return {
      Enter: () => {
        const tr = leaveKeyImage(this.editor.state);
        if (!tr) return false;
        this.editor.view.dispatch(tr);
        return true;
      },
    };
  },
  addProseMirrorPlugins: () => [
    new Plugin({
      key: new PluginKey("keyImageGuard"),
      appendTransaction: (transactions, _before, state) =>
        transactions.some((transaction) => transaction.docChanged)
          ? dropRepeatedKeyImages(state)
          : null,
    }),
  ],
});

/** The key image node. */
export const KeyImage = Node.create<KeyImageOptions>({
  name: KEY_IMAGE_NODE,
  group: "block",
  content: CAPTION_NODE,
  draggable: true,
  selectable: true,
  isolating: true,
  defining: true,
  addOptions: () => ({ view: null }),
  addExtensions: () => [KeyImageGuard],
  addAttributes: () => ({
    id: {
      default: null,
      parseHTML: (element) => element.getAttribute("data-key-image"),
      renderHTML: (attributes) => ({ "data-key-image": attributes.id }),
    },
  }),
  parseHTML: () => [{ tag: "figure[data-key-image]" }],
  renderHTML: ({ HTMLAttributes }) => [
    "figure",
    mergeAttributes(HTMLAttributes),
    0,
  ],
  addNodeView() {
    const { view } = this.options;
    if (!view) throw new Error("KeyImage needs its node view component");
    return ReactNodeViewRenderer(view);
  },
  addKeyboardShortcuts() {
    const run = (tr: ReturnType<typeof moveKeyImage>) => {
      if (!tr) return false;
      this.editor.view.dispatch(tr);
      return true;
    };
    return {
      "Alt-ArrowUp": () => run(moveKeyImage(this.editor.state, -1)),
      "Alt-ArrowDown": () => run(moveKeyImage(this.editor.state, 1)),
      Backspace: () =>
        run(selectKeyImageBeforeDeleting(this.editor.state, "Backspace")),
      Delete: () =>
        run(selectKeyImageBeforeDeleting(this.editor.state, "Delete")),
    };
  },
});
