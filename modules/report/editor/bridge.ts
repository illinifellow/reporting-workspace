/**
 * The report editor's command API: how sagas, commands, checks, AI and voice act on the open
 * editor without holding it.
 *
 * The editor component registers its TipTap instance here while it is mounted (one per window).
 * Every function is a no-op returning `false` / `null` when no editor is registered or it is
 * read-only, so a caller never needs to know whether the report pane is open.
 *
 * - `insertAtCaret(text)` — inserts text (or nodes) at the remembered caret;
 * - `selectByQuote(quote, block?)` — selects the first occurrence of a phrase (optionally in one
 *   top-level block); `rangeOfQuote` finds it without selecting;
 * - `replaceQuote(quote, replacement, highlight?, block?)` — replaces it, optionally highlighting the
 *   result;
 * - `replaceDocument(caseId, document)` — swaps the whole text (a merge, a server version);
 * - `insertKeyImage(...)` — inserts a captured frame at the caret or at a drop position;
 * - `highlight(...)` / `removeHighlights(...)` — text highlights by kind (see `highlights.ts`);
 * - `runEditorCommand(name)` — toolbar and chord actions by name.
 */
import type { Editor } from "@tiptap/core";
import { NodeSelection, TextSelection } from "@tiptap/pm/state";
import { REPORT_CONFIG } from "@/modules/report/config";
import type { DocumentNode } from "@/modules/report/schema";
import { pendingDropPos, settleDrop } from "@/modules/report/editor/dropZone";
import {
  KEY_IMAGE_NODE,
  keyImageInsertPoint,
  moveKeyImage,
  setSelectionAsCaption,
} from "@/modules/report/editor/keyImageRules";
import type { KeyImageTarget } from "@/modules/keyimage/types";

let current: { editor: Editor; caseId: string } | null = null;

/**
 * Registers the mounted editor.
 *
 * @param editor - The TipTap editor.
 * @param caseId - The case whose report it shows.
 */
export const registerEditor = (editor: Editor, caseId: string): void => {
  current = { editor, caseId };
};

/**
 * Unregisters an editor (only if it is the registered one).
 *
 * @param editor - The editor being destroyed.
 */
export const unregisterEditor = (editor: Editor): void => {
  if (current?.editor === editor) current = null;
};

/**
 * @param caseId - Expected case, or omitted for any.
 * @returns The registered editor when it is editable (and shows `caseId`), else `null`.
 */
const editableEditor = (caseId?: string): Editor | null =>
  current &&
  !current.editor.isDestroyed &&
  current.editor.isEditable &&
  (!caseId || current.caseId === caseId)
    ? current.editor
    : null;

/**
 * @returns The registered editor's document as JSON, or `null` without an editor.
 */
export const getEditorDocument = (): DocumentNode | null =>
  current && !current.editor.isDestroyed
    ? (current.editor.getJSON() as DocumentNode)
    : null;

/**
 * Inserts text or nodes at the remembered caret (replacing a selection).
 *
 * @param content - Plain text, or document nodes.
 * @returns Whether anything was inserted.
 */
export const insertAtCaret = (content: string | DocumentNode[]): boolean => {
  const editor = editableEditor();
  if (!editor) return false;
  return editor.chain().focus().insertContent(content).run();
};

/**
 * Finds the first occurrence of a phrase in the document's text blocks.
 *
 * @param editor - Editor.
 * @param quote - Exact phrase (case-sensitive).
 * @param blockIndex - Index of the top-level block to search, or omitted for the whole document.
 * @returns `{ from, to }`, or `null` when absent. Phrases crossing block boundaries are not found.
 */
const findQuote = (
  editor: Editor,
  quote: string,
  blockIndex?: number,
): { from: number; to: number } | null => {
  if (!quote) return null;
  let found: { from: number; to: number } | null = null;
  const { doc } = editor.state;
  const scope =
    blockIndex === undefined || blockIndex >= doc.childCount
      ? null
      : { from: positionOfChild(doc, blockIndex) };
  doc.descendants((node, pos) => {
    if (found) return false;
    if (scope && pos < scope.from) return true;
    if (scope && pos >= scope.from + doc.child(blockIndex as number).nodeSize)
      return false;
    if (!node.isTextblock) return true;
    const index = node.textContent.indexOf(quote);
    if (index < 0) return false;
    // Map the text offset to a position: walk the inline children.
    let offset = 0;
    let start: number | null = null;
    let end: number | null = null;
    node.forEach((child, childOffset) => {
      const length = child.isText ? (child.text?.length ?? 0) : 0;
      if (start === null && index < offset + length)
        start = pos + 1 + childOffset + (index - offset);
      if (end === null && index + quote.length <= offset + length)
        end = pos + 1 + childOffset + (index + quote.length - offset);
      offset += length;
    });
    if (start !== null && end !== null) found = { from: start, to: end };
    return false;
  });
  return found;
};

/**
 * The position where a top-level block starts.
 *
 * @param doc - Document node.
 * @param index - Index of the block.
 * @returns Its position.
 */
const positionOfChild = (
  doc: Editor["state"]["doc"],
  index: number,
): number => {
  let position = 0;
  for (let child = 0; child < index; child += 1)
    position += doc.child(child).nodeSize;
  return position;
};

/**
 * Finds a phrase, optionally inside one top-level block.
 *
 * @param quote - Exact phrase.
 * @param blockIndex - Index of the top-level block to search, or omitted for the whole document.
 * @returns `{ from, to }`, or `null` without an editor or when absent.
 */
export const rangeOfQuote = (
  quote: string,
  blockIndex?: number,
): { from: number; to: number } | null =>
  current && !current.editor.isDestroyed
    ? findQuote(current.editor, quote, blockIndex)
    : null;

/**
 * Puts the caret at the start of a top-level block and scrolls to it (a check pointing at a key
 * image or a section).
 *
 * @param blockIndex - Index of the block.
 * @returns Whether the block exists in the registered editor.
 */
export const focusBlock = (blockIndex: number): boolean => {
  if (!current || current.editor.isDestroyed) return false;
  const { doc } = current.editor.state;
  if (blockIndex < 0 || blockIndex >= doc.childCount) return false;
  const pos = positionOfChild(doc, blockIndex);
  const node = doc.child(blockIndex);
  const chain = current.editor.chain().focus();
  return (
    node.isTextblock
      ? chain.setTextSelection(pos + 1)
      : chain.setNodeSelection(pos)
  )
    .scrollIntoView()
    .run();
};

/**
 * Highlights the text of a run of top-level blocks (a section Generate conclusion wrote).
 *
 * @param kind - Highlight kind.
 * @param fromBlock - First block index.
 * @param toBlock - Index after the last block.
 * @returns The highlight id, or `null` without an editor or for an empty run.
 */
export const highlightBlocks = (
  kind: string,
  fromBlock: number,
  toBlock: number,
): string | null => {
  if (!current || current.editor.isDestroyed) return null;
  const { doc } = current.editor.state;
  const end = Math.min(toBlock, doc.childCount);
  if (fromBlock >= end) return null;
  const from = positionOfChild(doc, fromBlock) + 1;
  const to = positionOfChild(doc, end) - 1;
  return to > from ? highlight(kind, from, to) : null;
};

/**
 * Replaces the whole document (a merge, a version from the server) without announcing a change:
 * the caller already put the new text in the store.
 *
 * @param caseId - The case the document belongs to.
 * @param document - The new document.
 * @returns Whether an editor of that case took it.
 */
export const replaceDocument = (
  caseId: string,
  document: DocumentNode,
): boolean => {
  if (!current || current.editor.isDestroyed || current.caseId !== caseId)
    return false;
  const { editor } = current;
  const { from } = editor.state.selection;
  editor.commands.setContent(document, { emitUpdate: false });
  const end = editor.state.doc.content.size;
  editor.commands.setTextSelection(Math.min(from, end));
  return true;
};

/**
 * Selects the first occurrence of a phrase and scrolls to it.
 *
 * @param quote - Exact phrase.
 * @param blockIndex - Index of the top-level block to search, or omitted.
 * @returns Whether it was found.
 */
export const selectByQuote = (quote: string, blockIndex?: number): boolean => {
  if (!current || current.editor.isDestroyed) return false;
  const range = findQuote(current.editor, quote, blockIndex);
  if (!range) return false;
  return current.editor
    .chain()
    .focus()
    .setTextSelection(range)
    .scrollIntoView()
    .run();
};

/**
 * Replaces the first occurrence of a phrase.
 *
 * @param quote - Exact phrase.
 * @param replacement - New text (Latin-only filtering applies).
 * @param highlightKind - Highlight kind to put over the new text (`added`), or omitted.
 * @param blockIndex - Index of the top-level block to search, or omitted for the whole document.
 * @returns Whether it was replaced.
 */
export const replaceQuote = (
  quote: string,
  replacement: string,
  highlightKind?: string,
  blockIndex?: number,
): boolean => {
  const editor = editableEditor();
  if (!editor) return false;
  const range = findQuote(editor, quote, blockIndex);
  if (!range) return false;
  const replaced = editor.chain().insertContentAt(range, replacement).run();
  if (replaced && highlightKind && replacement)
    highlight(highlightKind, range.from, range.from + replacement.length);
  return replaced;
};

/**
 * Highlights a range of the document.
 *
 * @param kind - Highlight kind from the config.
 * @param from - Start position.
 * @param to - End position.
 * @param givenId - Id to use (a check's issue id, so a click finds the issue), or omitted.
 * @returns The highlight id, or `null` without an editor or for an unknown kind.
 */
export const highlight = (
  kind: string,
  from: number,
  to: number,
  givenId?: string,
): string | null => {
  if (!current || current.editor.isDestroyed) return null;
  const config = REPORT_CONFIG.highlights[kind];
  if (!config) return null;
  const id =
    givenId ??
    `${kind}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
  const { editor } = current;
  editor.commands.addHighlights([{ id, kind, from, to }]);
  if (config.fadeMs > 0)
    setTimeout(() => {
      if (!editor.isDestroyed) editor.commands.removeHighlights([id]);
    }, config.fadeMs);
  return id;
};

/**
 * Removes highlights.
 *
 * @param ids - Highlight ids.
 */
export const removeHighlights = (ids: string[]): void => {
  if (current && !current.editor.isDestroyed)
    current.editor.commands.removeHighlights(ids);
};

/** A key image to insert. */
export interface KeyImageInsert {
  caseId: string;
  id: string;
  caption: string;
  target: KeyImageTarget;
  /** The capture request (a drop's position is kept under it). */
  requestId: string;
}

/**
 * Inserts a key image with its caption at the caret or the drop position, and puts the caret after
 * it (into the following paragraph, created when there is none).
 *
 * @param insert - Case, id, caption, target and request id.
 * @returns Whether it was inserted (`false` without an editable editor for that case).
 */
export const insertKeyImage = (insert: KeyImageInsert): boolean => {
  const editor = editableEditor(insert.caseId);
  if (!editor) return false;
  const { state, schema } = editor;
  const captionContent = insert.caption ? [schema.text(insert.caption)] : [];
  const image = schema.nodes[KEY_IMAGE_NODE].create(
    { id: insert.id },
    schema.nodes.caption.create(null, captionContent),
  );
  const tr = state.tr;
  let pos: number;
  if (insert.target.kind === "drop") {
    pos = pendingDropPos(state, insert.requestId) ?? insert.target.pos;
    pos = Math.max(0, Math.min(pos, state.doc.content.size));
    tr.insert(pos, image);
  } else {
    const point = keyImageInsertPoint(state);
    pos = point.pos;
    if (point.split) {
      tr.split(pos);
      pos += 1;
    }
    tr.insert(pos, image);
  }
  const after = pos + image.nodeSize;
  const next = tr.doc.nodeAt(after);
  if (insert.target.kind === "caret") {
    if (!next || !next.isTextblock)
      tr.insert(after, schema.nodes.paragraph.create());
    tr.setSelection(TextSelection.create(tr.doc, after + 1));
  }
  editor.view.dispatch(tr.scrollIntoView());
  if (insert.target.kind === "drop") settleDrop(editor.view, insert.requestId);
  return true;
};

/**
 * Forgets a drop whose capture failed.
 *
 * @param requestId - Capture request id.
 */
export const forgetDrop = (requestId: string): void => {
  if (current && !current.editor.isDestroyed)
    settleDrop(current.editor.view, requestId);
};

/**
 * Removes a key image by id.
 *
 * @param id - Key image id.
 * @returns Whether it was found and removed.
 */
export const removeKeyImage = (id: string): boolean => {
  const editor = editableEditor();
  if (!editor) return false;
  let found: { pos: number; size: number } | null = null;
  editor.state.doc.forEach((node, offset) => {
    if (node.type.name === KEY_IMAGE_NODE && node.attrs.id === id)
      found = { pos: offset, size: node.nodeSize };
  });
  if (!found) return false;
  const { pos, size } = found;
  editor.view.dispatch(editor.state.tr.delete(pos, pos + size));
  return true;
};

/**
 * Selects a key image by id (its handle was pressed).
 *
 * @param id - Key image id.
 */
export const selectKeyImage = (id: string): void => {
  if (!current || current.editor.isDestroyed) return;
  const { editor } = current;
  editor.state.doc.forEach((node, offset) => {
    if (node.type.name === KEY_IMAGE_NODE && node.attrs.id === id)
      editor.view.dispatch(
        editor.state.tr.setSelection(
          NodeSelection.create(editor.state.doc, offset),
        ),
      );
  });
};

/** Editor actions by name, for the toolbar, chords, the palette and voice. */
const EDITOR_COMMANDS: Readonly<Record<string, (editor: Editor) => boolean>> = {
  undo: (editor) => editor.chain().focus().undo().run(),
  redo: (editor) => editor.chain().focus().redo().run(),
  clear: (editor) => editor.chain().focus().clearContent(true).run(),
  "heading.section": (editor) =>
    editor
      .chain()
      .focus()
      .toggleHeading({ level: REPORT_CONFIG.headings.section as 1 })
      .run(),
  "heading.subsection": (editor) =>
    editor
      .chain()
      .focus()
      .toggleHeading({ level: REPORT_CONFIG.headings.subsection as 1 })
      .run(),
  bold: (editor) => editor.chain().focus().toggleBold().run(),
  italic: (editor) => editor.chain().focus().toggleItalic().run(),
  underline: (editor) => editor.chain().focus().toggleUnderline().run(),
  bulletList: (editor) => editor.chain().focus().toggleBulletList().run(),
  orderedList: (editor) => editor.chain().focus().toggleOrderedList().run(),
  clearFormatting: (editor) =>
    editor.chain().focus().unsetAllMarks().clearNodes().run(),
  setCaption: (editor) => {
    const tr = setSelectionAsCaption(editor.state);
    if (!tr) return false;
    editor.view.dispatch(tr);
    editor.commands.focus();
    return true;
  },
  "keyImage.moveUp": (editor) => {
    const tr = moveKeyImage(editor.state, -1);
    if (tr) editor.view.dispatch(tr);
    return Boolean(tr);
  },
  "keyImage.moveDown": (editor) => {
    const tr = moveKeyImage(editor.state, 1);
    if (tr) editor.view.dispatch(tr);
    return Boolean(tr);
  },
};

/**
 * Runs an editor action by name.
 *
 * @param name - `bold`, `heading.section`, `setCaption`, `keyImage.moveUp`, …
 * @returns Whether it ran (`false` for an unknown name, no editable editor, or an action that did
 *   not apply).
 */
export const runEditorCommand = (name: string): boolean => {
  const editor = editableEditor();
  const action = EDITOR_COMMANDS[name];
  return Boolean(editor && action && action(editor));
};

/** Names {@link runEditorCommand} accepts. */
export const EDITOR_COMMAND_NAMES = Object.keys(EDITOR_COMMANDS);
