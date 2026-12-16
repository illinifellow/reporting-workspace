/**
 * Rules of key image blocks in the report document, as pure ProseMirror functions (the editor's
 * keyboard, toolbar and drop handlers call them; tests run them on plain states).
 *
 * - A key image is a top-level block holding its caption; text deleted before or after it never
 *   takes it along. Backspace at the start of the block after an image, or Delete at the end of the
 *   block before one, first selects the image; the second press removes it.
 * - Alt+↑ / Alt+↓ moves the image (the caret may be in its caption, or the image selected) one block
 *   up or down.
 * - "Set as caption" moves the selected text of the paragraph right below an image into its caption.
 * - A frame dropped on the report lands between top-level blocks, at the boundary nearest the drop.
 */
import type { Node as ProseMirrorNode, ResolvedPos } from "@tiptap/pm/model";
import {
  NodeSelection,
  TextSelection,
  type EditorState,
  type Transaction,
} from "@tiptap/pm/state";

/** Name of the key image node type. */
export const KEY_IMAGE_NODE = "keyImage";

/** Name of the caption node type. */
export const CAPTION_NODE = "caption";

/** A key image found in the document. */
export interface KeyImageAt {
  node: ProseMirrorNode;
  /** Position right before the node. */
  pos: number;
}

/**
 * The key image a selection is on: a selected image, or the image whose caption holds the caret.
 *
 * @param state - Editor state.
 * @returns The image and its position, or `null`.
 */
export const keyImageAtSelection = (state: EditorState): KeyImageAt | null => {
  const { selection } = state;
  if (
    selection instanceof NodeSelection &&
    selection.node.type.name === KEY_IMAGE_NODE
  )
    return { node: selection.node, pos: selection.from };
  const { $from } = selection;
  for (let depth = $from.depth; depth > 0; depth -= 1)
    if ($from.node(depth).type.name === KEY_IMAGE_NODE)
      return { node: $from.node(depth), pos: $from.before(depth) };
  return null;
};

/**
 * Moves the key image at the selection one top-level block up or down.
 *
 * @param state - Editor state.
 * @param direction - `-1` up, `1` down.
 * @returns The transaction (the image stays selected), or `null` when there is no image at the
 *   selection or it is already first or last.
 */
export const moveKeyImage = (
  state: EditorState,
  direction: -1 | 1,
): Transaction | null => {
  const found = keyImageAtSelection(state);
  if (!found) return null;
  const $pos = state.doc.resolve(found.pos);
  if ($pos.depth !== 0) return null;
  const index = $pos.index(0);
  const neighbourIndex = index + direction;
  if (neighbourIndex < 0 || neighbourIndex >= state.doc.childCount) return null;
  const neighbour = state.doc.child(neighbourIndex);
  const tr = state.tr;
  const imageEnd = found.pos + found.node.nodeSize;
  let newPos: number;
  if (direction === -1) {
    const neighbourStart = found.pos - neighbour.nodeSize;
    tr.delete(found.pos, imageEnd);
    tr.insert(neighbourStart, found.node);
    newPos = neighbourStart;
  } else {
    tr.delete(found.pos, imageEnd);
    newPos = found.pos + neighbour.nodeSize;
    tr.insert(newPos, found.node);
  }
  tr.setSelection(NodeSelection.create(tr.doc, newPos));
  return tr.scrollIntoView();
};

/**
 * Backspace / Delete next to a key image: selects the image instead of merging into it.
 *
 * @param state - Editor state.
 * @param key - `Backspace` or `Delete`.
 * @returns A transaction selecting the image, or `null` when the key should act as usual (the
 *   caret is not at the edge of a block next to an image, or the image is already selected).
 */
export const selectKeyImageBeforeDeleting = (
  state: EditorState,
  key: "Backspace" | "Delete",
): Transaction | null => {
  const { selection } = state;
  if (!selection.empty || !(selection instanceof TextSelection)) return null;
  const { $from } = selection;
  // Inside a caption, the caret's edges never merge the caption out of its image.
  if ($from.parent.type.name === CAPTION_NODE) {
    const atStart = $from.parentOffset === 0;
    const atEnd = $from.parentOffset === $from.parent.content.size;
    if ((key === "Backspace" && atStart) || (key === "Delete" && atEnd)) {
      const image = keyImageAtSelection(state);
      return image
        ? state.tr.setSelection(NodeSelection.create(state.doc, image.pos))
        : null;
    }
    return null;
  }
  if ($from.depth < 1) return null;
  const topIndex = $from.index(0);
  if (key === "Backspace") {
    if ($from.parentOffset !== 0 || !isAtStartOfTop($from)) return null;
    if (topIndex === 0) return null;
    const before = state.doc.child(topIndex - 1);
    if (before.type.name !== KEY_IMAGE_NODE) return null;
    return state.tr.setSelection(
      NodeSelection.create(state.doc, $from.before(1) - before.nodeSize),
    );
  }
  if ($from.parentOffset !== $from.parent.content.size || !isAtEndOfTop($from))
    return null;
  if (topIndex + 1 >= state.doc.childCount) return null;
  const after = state.doc.child(topIndex + 1);
  if (after.type.name !== KEY_IMAGE_NODE) return null;
  return state.tr.setSelection(NodeSelection.create(state.doc, $from.after(1)));
};

/**
 * @param $pos - Resolved caret (depth ≥ 1).
 * @returns Whether the caret is at the very start of its top-level block (every ancestor below
 *   the top-level block is a first child and the caret is at offset 0).
 */
const isAtStartOfTop = ($pos: ResolvedPos): boolean =>
  $pos.pos === $pos.start(1) + $pos.depth - 1;

/**
 * @param $pos - Resolved caret (depth ≥ 1).
 * @returns Whether the caret is at the very end of its top-level block.
 */
const isAtEndOfTop = ($pos: ResolvedPos): boolean =>
  $pos.pos === $pos.end(1) - ($pos.depth - 1);

/**
 * Ids of every key image in a document.
 *
 * @param doc - Document node.
 * @returns Ids in document order.
 */
export const keyImageIdsOf = (doc: ProseMirrorNode): string[] => {
  const ids: string[] = [];
  doc.forEach((child) => {
    if (child.type.name === KEY_IMAGE_NODE) ids.push(String(child.attrs.id));
  });
  return ids;
};

/**
 * Why "Set as caption" cannot apply to the selection.
 *
 * @param state - Editor state.
 * @returns `null` when it can, else a reason key: `captionEmpty` (nothing selected),
 *   `captionManyParagraphs` (the selection spans blocks), `captionNoImage` (the paragraph is not
 *   right below a key image).
 */
export const captionBlockOf = (state: EditorState): string | null => {
  const { selection } = state;
  if (selection.empty) return "captionEmpty";
  const { $from, $to } = selection;
  if (!$from.sameParent($to) || $from.parent.type.name !== "paragraph")
    return "captionManyParagraphs";
  if ($from.depth !== 1) return "captionNoImage";
  const index = $from.index(0);
  if (index === 0 || state.doc.child(index - 1).type.name !== KEY_IMAGE_NODE)
    return "captionNoImage";
  return null;
};

/**
 * Moves the selected text into the caption of the key image right above its paragraph, replacing
 * the old caption; a paragraph left empty goes away.
 *
 * @param state - Editor state.
 * @returns The transaction, or `null` when {@link captionBlockOf} refuses.
 */
export const setSelectionAsCaption = (
  state: EditorState,
): Transaction | null => {
  if (captionBlockOf(state) !== null) return null;
  const { $from, from, to } = state.selection;
  const slice = state.doc.slice(from, to);
  const paragraphPos = $from.before(1);
  const paragraph = $from.parent;
  const imagePos = paragraphPos - state.doc.child($from.index(0) - 1).nodeSize;
  const image = state.doc.nodeAt(imagePos);
  if (!image) return null;
  const caption = image.child(0);
  const captionStart = imagePos + 2;
  const tr = state.tr;
  const leftEmpty = paragraph.textContent.length === to - from;
  if (leftEmpty) tr.delete(paragraphPos, paragraphPos + paragraph.nodeSize);
  else tr.delete(from, to);
  tr.replaceWith(
    captionStart,
    captionStart + caption.content.size,
    slice.content,
  );
  tr.setSelection(
    TextSelection.create(tr.doc, captionStart + slice.content.size),
  );
  return tr;
};

/**
 * The boundary between top-level blocks nearest a document position (a dropped frame lands there).
 *
 * @param doc - Document node.
 * @param pos - Position under the pointer.
 * @returns A position at depth 0, between two top-level blocks (or at either end).
 */
export const blockBoundaryNear = (
  doc: ProseMirrorNode,
  pos: number,
): number => {
  const clamped = Math.max(0, Math.min(pos, doc.content.size));
  const $pos = doc.resolve(clamped);
  if ($pos.depth === 0) return clamped;
  const start = $pos.before(1);
  const end = $pos.after(1);
  return clamped - start <= end - clamped ? start : end;
};

/**
 * Where a key image goes for a caret: inside a caption or on a selected image → after that image;
 * at the start of a top-level block → before it; at its end → after it; otherwise the caret itself
 * (the paragraph is split there).
 *
 * @param state - Editor state.
 * @returns `{ pos, split }`: the insert position and whether it is inside a textblock.
 */
export const keyImageInsertPoint = (
  state: EditorState,
): { pos: number; split: boolean } => {
  const image = keyImageAtSelection(state);
  if (image) return { pos: image.pos + image.node.nodeSize, split: false };
  const { $from } = state.selection;
  if ($from.depth === 0) return { pos: $from.pos, split: false };
  if ($from.parentOffset === 0 && $from.depth === 1)
    return { pos: $from.before(1), split: false };
  if ($from.parentOffset === $from.parent.content.size && $from.depth === 1)
    return { pos: $from.after(1), split: false };
  return { pos: $from.pos, split: $from.parent.isTextblock };
};
