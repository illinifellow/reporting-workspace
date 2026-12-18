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
 *   result; `applyEdits(edits)` replaces several quotes (or removes stray blocks) in one transaction,
 *   so one undo takes them all back;
 * - `replaceDocument(caseId, document)` — swaps the whole text (a merge, a server version);
 * - `adoptDocument(caseId, document, selection?)` — makes a past version the live text as the
 *   reader's edit (saved as a new version); `registerPreviewEditor` / `previewSelection` know the
 *   read-only editor of the version on view;
 * - `insertKeyImage(...)` — inserts a captured frame at the caret, at a drop position, or (no caret
 *   placed) after the Findings section; `claimKeyImageRequest(requestId)` lets one capture request
 *   take one image in this window however many times its answer arrives;
 * - `insertBlocksAt(block, nodes)` — inserts sections or paragraphs and puts the caret in the last;
 *   `focusCaption(block)` — puts the caret in a key image's caption;
 * - `highlight(...)` / `removeHighlights(...)` — text highlights by kind (see `highlights.ts`);
 *   `subscribeHighlightKinds` / `highlightKindsShown` tell which kinds are in the text now;
 * - `runEditorCommand(name, args?)` — toolbar and chord actions by name, and voice's text actions
 *   (`text.insert`, `text.select`, `text.replace`, `text.deleteLastSentence`, `text.scratch`, …);
 * - `hasQuote`, `hasSelection`, `canScratchDictation`, `textBeforeCaret` — what voice asks first.
 */
import type { Editor } from "@tiptap/core";
import { NodeSelection, TextSelection } from "@tiptap/pm/state";
import { REPORT_CONFIG } from "@/modules/report/config";
import type { DocumentNode } from "@/modules/report/schema";
import { pendingDropPos, settleDrop } from "@/modules/report/editor/dropZone";
import {
  KEY_IMAGE_NODE,
  keyImageFallbackPoint,
  keyImageIdsOf,
  keyImageInsertPoint,
  moveKeyImage,
  removeKeyImages,
  setSelectionAsCaption,
} from "@/modules/report/editor/keyImageRules";
import { highlightsOf } from "@/modules/report/editor/highlights";
import type { KeyImageTarget } from "@/modules/keyimage/types";

let current: { editor: Editor; caseId: string } | null = null;

/** Capture requests each editor already took an image for. */
const claimedRequests = new WeakMap<Editor, Set<string>>();

/**
 * Claims a capture request for the registered editor, so one request inserts one image in this
 * window however many times its answer arrives (a mirrored answer heard twice, a second store left
 * running by a hot reload in development).
 *
 * @param requestId - The capture request.
 * @returns `false` when the registered editor took this request before, else `true` (without an
 *   editor too: the insert then reports the editor unavailable).
 */
export const claimKeyImageRequest = (requestId: string): boolean => {
  if (!current || current.editor.isDestroyed) return true;
  const claimed = claimedRequests.get(current.editor) ?? new Set<string>();
  claimedRequests.set(current.editor, claimed);
  if (claimed.has(requestId)) return false;
  claimed.add(requestId);
  return true;
};

/**
 * Registers the mounted editor.
 *
 * @param editor - The TipTap editor.
 * @param caseId - The case whose report it shows.
 */
export const registerEditor = (editor: Editor, caseId: string): void => {
  current?.editor.off("transaction", refreshHighlightKinds);
  current = { editor, caseId };
  editor.on("transaction", refreshHighlightKinds);
  refreshHighlightKinds();
};

/**
 * Unregisters an editor (only if it is the registered one).
 *
 * @param editor - The editor being destroyed.
 */
export const unregisterEditor = (editor: Editor): void => {
  if (current?.editor !== editor) return;
  editor.off("transaction", refreshHighlightKinds);
  current = null;
  refreshHighlightKinds();
};

/** Listeners told when the set of highlight kinds in the text changes. */
const highlightKindListeners = new Set<() => void>();

/** The highlight kinds in the registered editor's text, sorted and space-separated. */
let shownHighlightKinds = "";

/** Reads the highlight kinds in the text and tells the listeners when the set changed. */
function refreshHighlightKinds(): void {
  const next =
    current && !current.editor.isDestroyed
      ? [
          ...new Set(
            highlightsOf(current.editor.state).map(
              (highlight) => highlight.kind,
            ),
          ),
        ]
          .sort()
          .join(" ")
      : "";
  if (next === shownHighlightKinds) return;
  shownHighlightKinds = next;
  highlightKindListeners.forEach((listener) => listener());
}

/**
 * Subscribes to the highlight kinds in the text (for `useSyncExternalStore`).
 *
 * @param listener - Called whenever a kind appears in the text or its last highlight goes.
 * @returns Unsubscribes.
 */
export const subscribeHighlightKinds = (listener: () => void): (() => void) => {
  highlightKindListeners.add(listener);
  return () => {
    highlightKindListeners.delete(listener);
  };
};

/**
 * @returns The highlight kinds in the registered editor's text now (a highlight on its way out
 *   no longer counts), sorted and space-separated; empty without an editor or highlights.
 */
export const highlightKindsShown = (): string => shownHighlightKinds;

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
 * Inserts top-level blocks before block `blockIndex` (or at the end) and puts the caret at the end
 * of the last inserted text block, so the reader types on.
 *
 * @param blockIndex - Index the first inserted block takes; the block count or more appends.
 * @param nodes - Top-level nodes (headings, paragraphs).
 * @returns Whether they were inserted.
 */
export const insertBlocksAt = (
  blockIndex: number,
  nodes: DocumentNode[],
): boolean => {
  const editor = editableEditor();
  if (!editor || !nodes.length) return false;
  const { doc } = editor.state;
  const index = Math.max(0, Math.min(blockIndex, doc.childCount));
  const pos =
    index >= doc.childCount ? doc.content.size : positionOfChild(doc, index);
  if (!editor.chain().insertContentAt(pos, nodes).run()) return false;
  const after = editor.state.doc;
  const last = after.child(index + nodes.length - 1);
  const caret =
    positionOfChild(after, index + nodes.length - 1) + last.nodeSize - 1;
  return editor.chain().focus().setTextSelection(caret).scrollIntoView().run();
};

/**
 * Puts the caret at the end of a key image's caption.
 *
 * @param blockIndex - Index of the key image block.
 * @returns Whether the block is a key image with a caption.
 */
export const focusCaption = (blockIndex: number): boolean => {
  const editor = editableEditor();
  if (!editor) return false;
  const { doc } = editor.state;
  if (blockIndex < 0 || blockIndex >= doc.childCount) return false;
  const node = doc.child(blockIndex);
  const caption = node.firstChild;
  if (node.type.name !== "keyImage" || caption?.type.name !== "caption")
    return false;
  // Inside the key image (+1) and its caption (+1), after the caption's text.
  const caret = positionOfChild(doc, blockIndex) + 2 + caption.content.size;
  return editor.chain().focus().setTextSelection(caret).scrollIntoView().run();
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
 * Sets the document the live editor measures its changes against.
 *
 * @param caseId - The case the baseline belongs to.
 * @param baseline - The baseline document.
 * @returns Whether an editor of that case took it.
 */
export const setEditorDiffBaseline = (
  caseId: string,
  baseline: DocumentNode,
): boolean => {
  if (!current || current.editor.isDestroyed || current.caseId !== caseId)
    return false;
  current.editor.commands.setDiffBaseline(baseline);
  return true;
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
 * Makes a document the live text as an edit of the reader (a past version taken as the base): the
 * change is announced, so the autosave saves it as a new version through the outbound journal.
 *
 * @param caseId - The case the document belongs to.
 * @param document - The new text.
 * @param selection - Where the caret goes (positions in `document`), or omitted for the end.
 * @returns Whether an editable editor of that case took it.
 */
export const adoptDocument = (
  caseId: string,
  document: DocumentNode,
  selection?: { anchor: number; head: number },
): boolean => {
  const editor = editableEditor(caseId);
  if (!editor) return false;
  editor.commands.setContent(document, { emitUpdate: true });
  const end = editor.state.doc.content.size;
  const clamp = (pos: number) => Math.max(0, Math.min(pos, end));
  editor.commands.setTextSelection(
    selection
      ? { from: clamp(selection.anchor), to: clamp(selection.head) }
      : end,
  );
  editor.commands.focus();
  return true;
};

/** The read-only editor of the version on view, or `null`. */
let preview: Editor | null = null;

/**
 * Registers the editor of the version on view.
 *
 * @param editor - Its TipTap editor, or `null` when it goes away.
 */
export const registerPreviewEditor = (editor: Editor | null): void => {
  preview = editor;
};

/**
 * @returns The selection in the version on view, or `null` without one.
 */
export const previewSelection = (): { anchor: number; head: number } | null =>
  preview && !preview.isDestroyed
    ? {
        anchor: preview.state.selection.anchor,
        head: preview.state.selection.head,
      }
    : null;

/**
 * @returns The schema of the registered editor (live or on view), or `null` without one.
 */
export const editorSchema = () =>
  current && !current.editor.isDestroyed
    ? current.editor.schema
    : preview && !preview.isDestroyed
      ? preview.schema
      : null;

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
 * Deletes a top-level block whose whole text is a stray phrase (a review's repeated stray paragraph).
 *
 * @param quote - The block's text.
 * @param blockIndex - Index of the top-level block.
 * @returns Whether the block was that text and is gone.
 */
export const removeStrayBlock = (
  quote: string,
  blockIndex: number,
): boolean => {
  const editor = editableEditor();
  if (!editor) return false;
  const { doc } = editor.state;
  if (blockIndex >= doc.childCount) return false;
  const block = doc.child(blockIndex);
  if (block.textContent.trim() !== quote.trim()) return false;
  const from = positionOfChild(doc, blockIndex);
  return editor
    .chain()
    .deleteRange({ from, to: from + block.nodeSize })
    .run();
};

/** One edit of {@link applyEdits}. */
export interface QuoteEdit {
  /** Exact phrase to replace, or the whole text of the block to remove. */
  quote: string;
  replacement: string;
  /** Index of the top-level block to search (the block to remove), or omitted for the whole text. */
  blockIndex?: number;
  /** Removes the whole top-level block `blockIndex` when its text is `quote`. */
  wholeBlock?: boolean;
  /** Highlight kind to put over the new text, or omitted. */
  highlightKind?: string;
}

/**
 * Applies several edits as one editor transaction (one undo step). Every edit is found in the text
 * as it stands before any of them; they are applied from the end of the document backwards, so
 * none moves another's place.
 *
 * @param edits - The edits.
 * @returns Per edit, whether it was applied: `false` when its quote is no longer in the text, it
 *   overlaps an edit after it, no editable editor is registered or the editor refused the change.
 */
export const applyEdits = (edits: QuoteEdit[]): boolean[] => {
  const applied = edits.map(() => false);
  const editor = editableEditor();
  if (!editor) return applied;
  const { doc } = editor.state;
  const placed = edits
    .map((edit, index) => {
      if (!edit.wholeBlock)
        return { index, range: findQuote(editor, edit.quote, edit.blockIndex) };
      const blockIndex = edit.blockIndex ?? doc.childCount;
      if (blockIndex >= doc.childCount) return { index, range: null };
      const block = doc.child(blockIndex);
      if (block.textContent.trim() !== edit.quote.trim())
        return { index, range: null };
      const from = positionOfChild(doc, blockIndex);
      return { index, range: { from, to: from + block.nodeSize } };
    })
    .filter(
      (
        entry,
      ): entry is { index: number; range: { from: number; to: number } } =>
        entry.range !== null,
    )
    .sort((first, second) => second.range.from - first.range.from);
  const { tr } = editor.state;
  const done: { index: number; from: number; steps: number }[] = [];
  let floor = Infinity;
  for (const { index, range } of placed) {
    if (range.to > floor) continue;
    const edit = edits[index];
    if (edit.wholeBlock) tr.delete(range.from, range.to);
    else tr.insertText(edit.replacement, range.from, range.to);
    done.push({ index, from: range.from, steps: tr.steps.length });
    floor = range.from;
  }
  if (!tr.docChanged) return applied;
  editor.view.dispatch(tr);
  if (editor.state.doc === doc) return applied;
  for (const { index, from, steps } of done) {
    applied[index] = true;
    const edit = edits[index];
    if (edit.wholeBlock || !edit.highlightKind || !edit.replacement) continue;
    const start = tr.mapping.slice(steps).map(from);
    highlight(edit.highlightKind, start, start + edit.replacement.length);
  }
  return applied;
};

/**
 * Highlights a range of the document.
 *
 * @param kind - Highlight kind from the config.
 * @param from - Start position.
 * @param to - End position.
 * @param givenId - Id to use (a check's issue id, so a click finds the issue), or omitted.
 * @param color - CSS colour of this highlight (a check's kind), or omitted for the kind's own.
 * @returns The highlight id, or `null` without an editor or for an unknown kind.
 */
export const highlight = (
  kind: string,
  from: number,
  to: number,
  givenId?: string,
  color?: string,
): string | null => {
  if (!current || current.editor.isDestroyed) return null;
  const config = REPORT_CONFIG.highlights[kind];
  if (!config) return null;
  const id =
    givenId ??
    `${kind}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
  const { editor } = current;
  editor.commands.addHighlights([{ id, kind, from, to, color }]);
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
  /** Whether the reader placed a caret in the report; without one a caret capture goes after the
   * `keyImageSection` section (else at the end). */
  caretPlaced: boolean;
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
  } else if (!insert.caretPlaced) {
    pos = keyImageFallbackPoint(
      state.doc,
      REPORT_CONFIG.headings.section,
      REPORT_CONFIG.keyImageSection,
    );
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

/**
 * Every occurrence of a phrase in the document's text blocks, case ignored.
 *
 * @param editor - Editor.
 * @param quote - Phrase.
 * @returns `{ from, to }` of each occurrence, in document order; none for an empty phrase.
 */
const occurrencesOf = (
  editor: Editor,
  quote: string,
): { from: number; to: number }[] => {
  const needle = quote.trim().toLowerCase();
  if (!needle) return [];
  const found: { from: number; to: number }[] = [];
  editor.state.doc.descendants((node, pos) => {
    if (!node.isTextblock) return true;
    const pieces: { start: number; text: string }[] = [];
    node.forEach((child, childOffset) => {
      if (child.isText && child.text)
        pieces.push({ start: pos + 1 + childOffset, text: child.text });
    });
    const text = pieces
      .map((piece) => piece.text)
      .join("")
      .toLowerCase();
    const positionAt = (index: number): number => {
      let offset = 0;
      for (const piece of pieces) {
        if (index <= offset + piece.text.length)
          return piece.start + (index - offset);
        offset += piece.text.length;
      }
      return pos + node.nodeSize - 1;
    };
    for (
      let index = text.indexOf(needle);
      index >= 0;
      index = text.indexOf(needle, index + 1)
    )
      found.push({
        from: positionAt(index),
        to: positionAt(index + needle.length),
      });
    return false;
  });
  return found;
};

/** The text voice inserted last, so "scratch that" can take it back while it is unchanged. */
let lastDictation: { from: number; to: number; text: string } | null = null;

/**
 * The occurrence of a phrase nearest to where the reader works: the text dictated last, else the
 * caret.
 *
 * @param editor - Editor.
 * @param quote - Phrase, case ignored.
 * @returns The nearest occurrence, or `null` when there is none.
 */
const nearestOccurrence = (
  editor: Editor,
  quote: string,
): { from: number; to: number } | null => {
  const anchor = lastDictation?.to ?? editor.state.selection.from;
  return (
    occurrencesOf(editor, quote).sort(
      (left, right) =>
        Math.abs(left.from - anchor) - Math.abs(right.from - anchor),
    )[0] ?? null
  );
};

/**
 * Whether a phrase occurs in the registered editor's text.
 *
 * @param quote - Phrase, case ignored.
 * @returns True when it occurs at least once.
 */
export const hasQuote = (quote: string): boolean =>
  Boolean(
    current &&
    !current.editor.isDestroyed &&
    occurrencesOf(current.editor, quote).length,
  );

/**
 * @returns The text of the caret's paragraph before the caret, "" without an editor.
 */
export const textBeforeCaret = (): string => {
  if (!current || current.editor.isDestroyed) return "";
  const { $from } = current.editor.state.selection;
  return $from.parent.textBetween(0, $from.parentOffset, undefined, " ");
};

/** @returns Whether the registered editor has a non-empty selection. */
export const hasSelection = (): boolean =>
  Boolean(
    current &&
    !current.editor.isDestroyed &&
    !current.editor.state.selection.empty,
  );

/** @returns Whether the registered editor's report holds a key image. */
export const hasKeyImages = (): boolean =>
  Boolean(
    current &&
    !current.editor.isDestroyed &&
    keyImageIdsOf(current.editor.state.doc).length,
  );

/** @returns Whether the text dictated last can still be taken back. */
export const canScratchDictation = (): boolean => {
  if (!lastDictation || !current || current.editor.isDestroyed) return false;
  const { doc } = current.editor.state;
  return (
    lastDictation.to <= doc.content.size &&
    doc.textBetween(lastDictation.from, lastDictation.to, "\n\n", "\n") ===
      lastDictation.text
  );
};

/** Highlight kind of dictated text (`config.yaml` → `highlights`). */
const DICTATED_HIGHLIGHT = "dictated";

/**
 * Inserts dictated text at the caret: `\n\n` splits the paragraph, `\n` breaks the line. The text
 * lights up and fades; it is remembered for "scratch that".
 *
 * @param editor - Editor.
 * @param text - Normalised dictation.
 * @returns Whether anything was inserted.
 */
const insertDictation = (editor: Editor, text: string): boolean => {
  if (!text) return false;
  const from = editor.state.selection.from;
  const chain = editor.chain().focus().deleteSelection();
  text.split("\n\n").forEach((paragraph, paragraphIndex) => {
    if (paragraphIndex > 0) chain.splitBlock();
    paragraph.split("\n").forEach((line, lineIndex) => {
      if (lineIndex > 0) chain.setHardBreak();
      if (line) chain.insertContent(line);
    });
  });
  if (!chain.run()) return false;
  const to = editor.state.selection.from;
  lastDictation = {
    from,
    to,
    text: editor.state.doc.textBetween(from, to, "\n\n", "\n"),
  };
  highlight(DICTATED_HIGHLIGHT, from, to);
  return true;
};

/**
 * Deletes the sentence before the caret (from the end of the previous sentence), in the caret's
 * paragraph, or the previous paragraph's last sentence when the caret stands at a paragraph start.
 *
 * @param editor - Editor.
 * @returns Whether a sentence was deleted.
 */
const deleteLastSentence = (editor: Editor): boolean => {
  const { $from } = editor.state.selection;
  let block = $from.parent;
  let blockStart = $from.start();
  let end = $from.pos;
  if (
    $from.parentOffset === 0 ||
    !block.textBetween(0, $from.parentOffset).trim()
  ) {
    const before = editor.state.doc.resolve(Math.max(0, $from.before()));
    const previous = before.nodeBefore;
    if (!previous?.isTextblock) return false;
    block = previous;
    blockStart = $from.before() - previous.nodeSize + 1;
    end = blockStart + previous.content.size;
  }
  const text = block.textBetween(0, end - blockStart, undefined, " ");
  const body = text.replace(/\s+$/, "");
  if (!body) return false;
  const boundary = Math.max(
    ...[". ", "? ", "! "].map((mark) => {
      const at = body.lastIndexOf(mark, body.length - 2);
      return at < 0 ? -1 : at + mark.length;
    }),
    0,
  );
  return editor
    .chain()
    .focus()
    .deleteRange({ from: blockStart + boundary, to: end })
    .run();
};

/**
 * Puts the caret in a section of the report: at its start in a new empty paragraph right under the
 * section heading, or at the end of its last paragraph. The section is the first top-level heading
 * of the section level whose words begin with the words said (or the other way round), up to the
 * next heading of that level or higher.
 *
 * @param editor - Editor.
 * @param heading - The section's name as said ("findings", "conclusion"); case and punctuation do
 *   not matter.
 * @param to - `top` for the start, `bottom` for the end.
 * @returns Whether the section exists and the caret was placed.
 */
const placeCaretInSection = (
  editor: Editor,
  heading: string,
  to: string,
): boolean => {
  const words = (text: string) =>
    text
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, " ")
      .trim();
  const wanted = words(heading);
  if (!wanted) return false;
  const { doc } = editor.state;
  const level = REPORT_CONFIG.headings.section;
  const isSectionHeading = (index: number) => {
    const node = doc.child(index);
    return node.type.name === "heading" && node.attrs.level <= level;
  };
  let start = -1;
  for (let index = 0; index < doc.childCount && start < 0; index += 1) {
    if (!isSectionHeading(index)) continue;
    const name = words(doc.child(index).textContent);
    if (name && (name.startsWith(wanted) || wanted.startsWith(name)))
      start = index;
  }
  if (start < 0) return false;
  let end = start + 1;
  while (end < doc.childCount && !isSectionHeading(end)) end += 1;
  if (to === "bottom")
    for (let index = end - 1; index > start; index -= 1) {
      const node = doc.child(index);
      if (!node.isTextblock || node.type.name === "heading") continue;
      const caret = positionOfChild(doc, index) + node.nodeSize - 1;
      return editor
        .chain()
        .focus()
        .setTextSelection(caret)
        .scrollIntoView()
        .run();
    }
  const position = positionOfChild(doc, start + 1 <= end ? start + 1 : end);
  return editor
    .chain()
    .focus()
    .insertContentAt(position, { type: "paragraph" })
    .setTextSelection(position + 1)
    .scrollIntoView()
    .run();
};

/** Editor actions by name, for the toolbar, chords, the palette and voice. */
const EDITOR_COMMANDS: Readonly<
  Record<string, (editor: Editor, args: Record<string, string>) => boolean>
> = {
  "diff.toggle": (editor) => editor.commands.toggleDiff(),
  "text.insert": (editor, args) => insertDictation(editor, args.text ?? ""),
  "text.caret": (editor, args) =>
    placeCaretInSection(editor, args.heading ?? "", args.to ?? "bottom"),
  "text.newLine": (editor) => editor.chain().focus().setHardBreak().run(),
  "text.newParagraph": (editor) => editor.chain().focus().splitBlock().run(),
  "text.deleteLastSentence": (editor) => deleteLastSentence(editor),
  "text.deleteSelection": (editor) =>
    !editor.state.selection.empty &&
    editor.chain().focus().deleteSelection().run(),
  "text.select": (editor, args) => {
    const range = nearestOccurrence(editor, args.quote ?? "");
    return Boolean(
      range &&
      editor.chain().focus().setTextSelection(range).scrollIntoView().run(),
    );
  },
  "text.selectAndDelete": (editor, args) => {
    const range = nearestOccurrence(editor, args.quote ?? "");
    return Boolean(range && editor.chain().focus().deleteRange(range).run());
  },
  "text.replace": (editor, args) => {
    const range = nearestOccurrence(editor, args.quote ?? "");
    const replacement = args.with ?? "";
    if (
      !range ||
      !editor.chain().focus().insertContentAt(range, replacement).run()
    )
      return false;
    if (replacement)
      highlight("added", range.from, range.from + replacement.length);
    return true;
  },
  "text.scratch": (editor) => {
    if (!canScratchDictation() || !lastDictation) return false;
    const range = { from: lastDictation.from, to: lastDictation.to };
    lastDictation = null;
    return editor.chain().focus().deleteRange(range).run();
  },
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
  "keyImage.removeLast": (editor) => {
    const tr = removeKeyImages(editor.state, "last");
    if (tr) editor.view.dispatch(tr);
    return Boolean(tr);
  },
  "keyImage.removeAll": (editor) => {
    const tr = removeKeyImages(editor.state, "all");
    if (tr) editor.view.dispatch(tr);
    return Boolean(tr);
  },
};

/**
 * Runs an editor action by name.
 *
 * @param name - `bold`, `heading.section`, `setCaption`, `keyImage.moveUp`, `text.insert`, …
 * @param args - The arguments of a text action (`text.insert { text }`, `text.select { quote }`,
 *   `text.replace { quote, with }`), omitted for the others.
 * @returns Whether it ran (`false` for an unknown name, no editable editor, or an action that did
 *   not apply).
 */
export const runEditorCommand = (name: string, args?: unknown): boolean => {
  const editor = editableEditor();
  const action = EDITOR_COMMANDS[name];
  return Boolean(
    editor && action && action(editor, (args ?? {}) as Record<string, string>),
  );
};

/** Names {@link runEditorCommand} accepts. */
export const EDITOR_COMMAND_NAMES = Object.keys(EDITOR_COMMANDS);
