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
 * - A frame dropped on the report, or a key image dragged by its frame, lands between top-level
 *   blocks: before or after the block under the pointer, never inside one.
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

/** A UUIDv7 in canonical form: its first 48 bits are the creation time in milliseconds. */
const UUID_V7 =
  /^([0-9a-f]{8})-([0-9a-f]{4})-7[0-9a-f]{3}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * @param id - Key image id.
 * @returns When it was made (milliseconds since the epoch), `-1` for an id that is not a UUIDv7.
 */
const madeAt = (id: string): number => {
  const parts = UUID_V7.exec(id);
  return parts ? parseInt(parts[1] + parts[2], 16) : -1;
};

/**
 * The key image added last: the one whose UUIDv7 id is newest; between ids that carry no time (or
 * the same time), the one further down the report.
 *
 * @param doc - Document node.
 * @returns Its id, or `null` when the report has no key image.
 */
export const lastKeyImageId = (doc: ProseMirrorNode): string | null => {
  let last: { id: string; at: number } | null = null;
  for (const id of keyImageIdsOf(doc)) {
    const at = madeAt(id);
    if (!last || at >= last.at) last = { id, at };
  }
  return last?.id ?? null;
};

/**
 * Removes key images in one transaction (one step of the editor's undo).
 *
 * @param state - Editor state.
 * @param which - `last`: the image added last ({@link lastKeyImageId}); `all`: every image.
 * @returns The transaction, or `null` when the report has no key image.
 */
export const removeKeyImages = (
  state: EditorState,
  which: "last" | "all",
): Transaction | null => {
  const lastId = which === "last" ? lastKeyImageId(state.doc) : null;
  const ranges: { from: number; to: number }[] = [];
  state.doc.forEach((node, offset) => {
    if (
      node.type.name === KEY_IMAGE_NODE &&
      (which === "all" || node.attrs.id === lastId)
    )
      ranges.push({ from: offset, to: offset + node.nodeSize });
  });
  if (!ranges.length) return null;
  const tr = state.tr;
  for (const { from, to } of ranges.reverse()) tr.delete(from, to);
  return tr.scrollIntoView();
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
 * The top-level block a document position falls in.
 *
 * @param doc - Document node.
 * @param pos - A position (clamped to the document); at depth 0 it names the block that starts
 *   there.
 * @returns The block's start and end (both at depth 0), or `null` at the very end of the document.
 */
export const topBlockAt = (
  doc: ProseMirrorNode,
  pos: number,
): { start: number; end: number } | null => {
  const clamped = Math.max(0, Math.min(pos, doc.content.size));
  const $pos = doc.resolve(clamped);
  if ($pos.depth > 0) return { start: $pos.before(1), end: $pos.after(1) };
  const block = $pos.nodeAfter;
  return block ? { start: clamped, end: clamped + block.nodeSize } : null;
};

/**
 * Where a block dropped on the report lands: always a boundary between two top-level blocks (or
 * either end of the document), never inside one, so a wrapped heading, a paragraph or a list item
 * is never split.
 *
 * @param doc - Document node.
 * @param pos - Position under the pointer.
 * @param lowerHalf - Whether the pointer is in the lower half of that position's top-level block:
 *   the boundary after the block, else the one before it.
 * @returns A position at depth 0.
 */
export const dropBoundaryAt = (
  doc: ProseMirrorNode,
  pos: number,
  lowerHalf: boolean,
): number => {
  const block = topBlockAt(doc, pos);
  if (!block) return doc.content.size;
  return lowerHalf ? block.end : block.start;
};

/**
 * Moves the top-level block at `from` to the boundary `to`, keeping it selected (a key image dragged
 * by its frame keeps its id and caption: it is the same node).
 *
 * @param state - Editor state.
 * @param from - Start of the moved top-level block.
 * @param to - Target boundary at depth 0, in the document before the move.
 * @returns The transaction, or `null` when `from` is not a top-level block, `to` is not a
 *   top-level boundary, or the block would stay where it is.
 */
export const moveTopBlock = (
  state: EditorState,
  from: number,
  to: number,
): Transaction | null => {
  const { doc } = state;
  if (from < 0 || from >= doc.content.size || to < 0 || to > doc.content.size)
    return null;
  if (doc.resolve(from).depth !== 0 || doc.resolve(to).depth !== 0) return null;
  const block = doc.nodeAt(from);
  if (!block) return null;
  const end = from + block.nodeSize;
  if (to === from || to === end) return null;
  const tr = state.tr.delete(from, end);
  const target = tr.mapping.map(to);
  tr.insert(target, block);
  tr.setSelection(NodeSelection.create(tr.doc, target));
  return tr.scrollIntoView();
};

/**
 * Where a key image goes for a caret: inside a caption or on a selected image → after that image;
 * at the start of a top-level block → before it; at its end → after it; inside a nested block (a list
 * item) → after the top-level block holding it, since a key image is only a top-level block;
 * otherwise the caret itself (the paragraph is split there).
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
  if ($from.depth > 1) return { pos: $from.after(1), split: false };
  return { pos: $from.pos, split: $from.parent.isTextblock };
};

/**
 * Where a key image goes when no caret was placed in the report: after the last block of the named
 * section (from its heading to the next heading of the same or a higher level), else at the end of
 * the document.
 *
 * @param doc - The document.
 * @param sectionLevel - Heading level of a section (`headings.section` of the report config).
 * @param sectionTitle - The section's title (`keyImageSection`); matched without case, surrounding
 *   spaces or a trailing colon.
 * @returns A position at depth 0.
 */
export const keyImageFallbackPoint = (
  doc: ProseMirrorNode,
  sectionLevel: number,
  sectionTitle: string,
): number => {
  const titleOf = (text: string) =>
    text.trim().replace(/:$/, "").trim().toLowerCase();
  const wanted = titleOf(sectionTitle);
  let inSection = false;
  let end: number | null = null;
  doc.forEach((node, offset) => {
    if (node.type.name === "heading" && node.attrs.level <= sectionLevel) {
      if (inSection) inSection = false;
      else if (end === null && titleOf(node.textContent) === wanted)
        inSection = true;
    }
    if (inSection) end = offset + node.nodeSize;
  });
  return end ?? doc.content.size;
};

/**
 * Enter in a caption or on a selected image: the caret moves to the start of the block after the
 * image (a new paragraph when none follows). A split would copy the image with its id, and the
 * server refuses a report holding one image twice.
 *
 * @param state - Editor state.
 * @returns The transaction, or `null` when the selection is not on a key image.
 */
export const leaveKeyImage = (state: EditorState): Transaction | null => {
  const image = keyImageAtSelection(state);
  if (!image) return null;
  const after = image.pos + image.node.nodeSize;
  const tr = state.tr;
  const next = tr.doc.nodeAt(after);
  if (!next || !next.isTextblock)
    tr.insert(after, state.schema.nodes.paragraph.create());
  return tr
    .setSelection(TextSelection.create(tr.doc, after + 1))
    .scrollIntoView();
};

/**
 * Removes every repeat of a key image id after its first occurrence (a split, a paste or a copy-drag
 * of an image already in the report), so the document always passes the server's one-image-once
 * rule.
 *
 * @param state - Editor state.
 * @returns The transaction, or `null` when every id is unique.
 */
export const dropRepeatedKeyImages = (
  state: EditorState,
): Transaction | null => {
  const seen = new Set<string>();
  const repeats: { pos: number; size: number }[] = [];
  state.doc.descendants((node, pos) => {
    if (node.type.name !== KEY_IMAGE_NODE) return true;
    const id = String(node.attrs.id);
    if (seen.has(id)) repeats.push({ pos, size: node.nodeSize });
    else seen.add(id);
    return false;
  });
  if (!repeats.length) return null;
  const tr = state.tr;
  repeats.reverse().forEach(({ pos, size }) => tr.delete(pos, pos + size));
  return tr;
};
