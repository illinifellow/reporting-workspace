/**
 * What changed in the report against a baseline version, drawn over the document as decorations
 * and never stored in it.
 *
 * Both documents are flattened (blocks joined by a newline) and compared by characters with
 * `diff-match-patch`, its search bounded like any interactive diff. A key image enters the flat
 * text as one character of its own, a token taken by its id, so the comparison treats it as a whole
 * block: its caption never joins the text around it, and the text diff never runs across it. Inserted
 * text gets the `added` class over its own characters; text deleted inside a block that stays is a
 * widget at the place it was taken from, showing the removed text struck through. A whole block
 * deleted (a paragraph, a heading, a list item) is a block of its own at its old place, between the
 * blocks around it and in body type, its text struck through: it never joins a neighbour's line or
 * takes its style. An added block is its own block already, its text marked added. An image added since the baseline gets the
 * added-image class on its node; one removed is a ghost widget at its old place (the picture and
 * caption it had, not interactive); a moved image is both. The caption of an image present on both
 * sides is compared on its own, like any text. The marks show only while the diff is on
 * (`toggleDiff`); they follow every edit, since they are rebuilt from the current document.
 */
import { Extension } from "@tiptap/core";
import type { Node as ProseMirrorNode } from "@tiptap/pm/model";
import { Plugin, PluginKey, type EditorState } from "@tiptap/pm/state";
import { Decoration, DecorationSet } from "@tiptap/pm/view";
import DiffMatchPatch from "diff-match-patch";
import { KEY_IMAGE_NODE } from "@/modules/report/editor/keyImageRules";
import type { DocumentNode } from "@/modules/report/schema";

/**
 * Text of a document (or of one caption) with where each character lives.
 *
 * `positions` holds the document position of each character: `-1` for a block break, the node's
 * own position for a key image token. `blocks` holds, per character, the position of the top-level
 * block it belongs to (a break: the block after it). `lines` holds, per character, the content start
 * of the textblock it belongs to (a break: the textblock after it; a key image token: the image's
 * own position). `start` and `end` bound the flattened range.
 */
export interface FlatText {
  text: string;
  positions: number[];
  blocks: number[];
  lines: number[];
  start: number;
  end: number;
}

/** A key image of a flattened document: its node position and its caption, flattened. */
export interface FlatImage {
  pos: number;
  caption: FlatText;
}

/** A flattened document: its text and the key images its tokens stand for, by id. */
export interface FlatDocument extends FlatText {
  images: Map<string, FlatImage>;
}

/** A run of inserted text, or an inserted key image node, in document positions. */
export interface AddedRange {
  from: number;
  to: number;
}

/** A run of deleted text and the document position it was taken from. */
export interface RemovedRun {
  pos: number;
  text: string;
}

/** A whole block removed since the baseline: the boundary it stood at and its text. */
export interface RemovedBlock {
  pos: number;
  text: string;
}

/** A key image removed since the baseline: the block boundary it stood at, its id and caption. */
export interface RemovedImage {
  pos: number;
  id: string;
  caption: string;
}

/** Changes of a document against its baseline. */
export interface DiffMarks {
  added: AddedRange[];
  removed: RemovedRun[];
  removedBlocks: RemovedBlock[];
  addedImages: AddedRange[];
  removedImages: RemovedImage[];
}

/** First character of the Unicode private use area; key image tokens count up from it. */
const TOKEN_BASE = 0xe000;

/** Size of the private use area, the most key images one comparison can tell apart. */
const TOKEN_COUNT = 0x1900;

/**
 * Hands each key image id one private use character for the length of one comparison, the same on
 * both sides, so an image is equal to itself and to nothing else.
 */
export class ImageTokens {
  private readonly tokens = new Map<string, string>();

  private readonly ids = new Map<string, string>();

  /**
   * @param id - A key image id.
   * @returns Its token, given on first sight.
   * @throws When more images than the private use area holds take part in one comparison.
   */
  tokenOf(id: string): string {
    const known = this.tokens.get(id);
    if (known) return known;
    if (this.tokens.size >= TOKEN_COUNT)
      throw new Error(
        `diff: more than ${TOKEN_COUNT} key images in one comparison`,
      );
    const token = String.fromCharCode(TOKEN_BASE + this.tokens.size);
    this.tokens.set(id, token);
    this.ids.set(token, id);
    return token;
  }

  /**
   * @param character - One character of a flat text.
   * @returns The id of the key image it stands for; `null` for a text character.
   */
  idOf(character: string): string | null {
    return this.ids.get(character) ?? null;
  }
}

/** The one diff engine; its search is bounded so a long report never blocks typing. */
const engine = new DiffMatchPatch();
engine.Diff_Timeout = 0.1;

/**
 * Flattens the textblocks under a node, keeping where each character lives.
 *
 * @param node - The node whose content is flattened.
 * @param offset - Document position of the node's content start.
 * @param block - Position of the top-level block the content belongs to.
 * @param flat - The text being built, extended in place.
 */
const flattenText = (
  node: ProseMirrorNode,
  offset: number,
  block: number,
  flat: FlatText,
): void => {
  // Text directly under a textblock belongs to it; a container's text to the textblock last entered.
  let line = offset;
  node.descendants((child, pos) => {
    if (child.isTextblock) {
      line = offset + pos + 1;
      if (flat.text) {
        flat.text += "\n";
        flat.positions.push(-1);
        flat.blocks.push(block);
        flat.lines.push(line);
      }
    }
    if (child.isText && child.text)
      for (let index = 0; index < child.text.length; index += 1) {
        flat.text += child.text[index];
        flat.positions.push(offset + pos + index);
        flat.blocks.push(block);
        flat.lines.push(line);
      }
    return true;
  });
};

/**
 * @param node - A top-level block that is not a key image.
 * @param pos - Its document position.
 * @returns The content start of its first textblock (itself when it is one); `pos` when it has none.
 */
const firstLineOf = (node: ProseMirrorNode, pos: number): number => {
  if (node.isTextblock) return pos + 1;
  let line = pos;
  node.descendants((child, inner) => {
    if (line !== pos) return false;
    if (child.isTextblock) line = pos + 1 + inner + 1;
    return line === pos;
  });
  return line;
};

/**
 * Flattens a document to text, keeping where each character lives; each key image becomes its token
 * (between breaks, like a block) and its caption is flattened apart.
 *
 * @param doc - A ProseMirror document.
 * @param tokens - The token table of the comparison; a fresh one when the document is read alone.
 * @returns Its text (textblocks joined by `\n`), a position and a block per character, its images.
 */
export const flattenDocument = (
  doc: ProseMirrorNode,
  tokens: ImageTokens = new ImageTokens(),
): FlatDocument => {
  const flat: FlatDocument = {
    text: "",
    positions: [],
    blocks: [],
    lines: [],
    start: 0,
    end: doc.content.size,
    images: new Map(),
  };
  doc.forEach((child, pos) => {
    if (child.type.name !== KEY_IMAGE_NODE) {
      if (flat.text) {
        flat.text += "\n";
        flat.positions.push(-1);
        flat.blocks.push(pos);
        flat.lines.push(firstLineOf(child, pos));
      }
      // The block's own break is written above; `flattenText` adds those between its inner blocks.
      const inner: FlatText = {
        text: "",
        positions: [],
        blocks: [],
        lines: [],
        start: pos,
        end: pos + child.nodeSize,
      };
      flattenText(child, pos + 1, pos, inner);
      flat.text += inner.text;
      flat.positions.push(...inner.positions);
      flat.blocks.push(...inner.blocks);
      flat.lines.push(...inner.lines);
      return;
    }
    const id = String(child.attrs.id);
    if (flat.text) {
      flat.text += "\n";
      flat.positions.push(-1);
      flat.blocks.push(pos);
      flat.lines.push(pos);
    }
    flat.text += tokens.tokenOf(id);
    flat.positions.push(pos);
    flat.blocks.push(pos);
    flat.lines.push(pos);
    // The caption's content starts past the image's and the caption's opening tokens.
    const caption: FlatText = {
      text: "",
      positions: [],
      blocks: [],
      lines: [],
      start: pos + 2,
      end: pos + child.nodeSize - 2,
    };
    flattenText(child, pos + 1, pos, caption);
    flat.images.set(id, { pos, caption });
  });
  return flat;
};

/**
 * Compares a flat text with the baseline text.
 *
 * @param baseline - Flattened text of the baseline.
 * @param current - Flattened current text.
 * @param tokens - The token table both sides were flattened with; without it every character is
 *   text.
 * @param boundary - Turns the content start of a current textblock (or a key image's position) into
 *   the block boundary a removed block is drawn at: before it, or after it when `after`; without it
 *   the content start itself.
 * @returns Inserted text ranges (block breaks left out, neighbouring characters merged); text deleted
 *   inside a line anchored at the next current text character of the same line, else just past the
 *   previous one, else in the empty line it was taken from, else at the next text character or key
 *   image anywhere (`current.start` when none exists); every baseline line deleted whole as a removed
 *   block before the current line its place falls on (after the last line at the end, `current.start`
 *   when the text is empty); inserted key image tokens as their node's start (`to` left at
 *   `from + 1`, the token's width) and deleted ones anchored at the boundary of the top-level block
 *   that follows them (`current.end` at the end), with no caption.
 */
export const diffMarks = (
  baseline: string,
  current: FlatText,
  tokens?: ImageTokens,
  boundary: (line: number, after: boolean) => number = (line) => line,
): DiffMarks => {
  const diffs = engine.diff_main(baseline, current.text);
  engine.diff_cleanupSemantic(diffs);
  const marks: DiffMarks = {
    added: [],
    removed: [],
    removedBlocks: [],
    addedImages: [],
    removedImages: [],
  };
  const imageAt = (index: number) =>
    tokens?.idOf(current.text[index] ?? "") ?? null;
  const isBreak = (index: number) => current.text[index] === "\n";
  const textAnchor = (index: number): number => {
    for (let next = index; next < current.positions.length; next += 1) {
      if (imageAt(next) !== null || isBreak(next)) break;
      if (current.positions[next] >= 0) return current.positions[next];
    }
    for (let previous = index - 1; previous >= 0; previous -= 1) {
      if (imageAt(previous) !== null) break;
      // A break reached first: the deletion sits in the empty line after it.
      if (isBreak(previous)) return current.lines[previous];
      if (current.positions[previous] >= 0)
        return current.positions[previous] + 1;
    }
    for (let next = index; next < current.positions.length; next += 1) {
      if (imageAt(next) !== null) return current.positions[next];
      if (current.positions[next] >= 0) return current.positions[next];
    }
    return current.start;
  };
  const lineAnchor = (index: number): number => {
    const { length } = current.text;
    if (!length) return current.start;
    if (index < length) return boundary(current.lines[index], false);
    // At the end: before a last line left empty, else after the last line.
    return boundary(current.lines[length - 1], !isBreak(length - 1));
  };
  const blockAnchor = (index: number): number => {
    for (let next = index; next < current.positions.length; next += 1)
      if (current.positions[next] >= 0) return current.blocks[next];
    return current.end;
  };
  const lineStartsAt = (index: number) =>
    index === 0 || baseline[index - 1] === "\n";
  const lineEndsAt = (index: number) =>
    index === baseline.length || baseline[index] === "\n";
  /** Splits deleted text into whole lines (removed blocks) and pieces of lines kept (removed runs). */
  const removeText = (text: string, from: number) => {
    let start = from;
    for (const piece of text.split("\n")) {
      const end = start + piece.length;
      const visible = piece.trim();
      if (visible)
        if (lineStartsAt(start) && lineEndsAt(end))
          marks.removedBlocks.push({ pos: lineAnchor(offset), text: visible });
        else marks.removed.push({ pos: textAnchor(offset), text: visible });
      start = end + 1;
    }
  };
  let offset = 0;
  let baselineOffset = 0;
  for (const [operation, text] of diffs) {
    if (operation === DiffMatchPatch.DIFF_DELETE) {
      let from = baselineOffset;
      let run = "";
      const flush = () => {
        removeText(run, from);
        from += run.length;
        run = "";
      };
      for (const character of text) {
        const id = tokens?.idOf(character) ?? null;
        if (id === null) {
          run += character;
          continue;
        }
        flush();
        from += 1;
        marks.removedImages.push({ pos: blockAnchor(offset), id, caption: "" });
      }
      flush();
      baselineOffset += text.length;
      continue;
    }
    if (operation === DiffMatchPatch.DIFF_EQUAL) baselineOffset += text.length;
    if (operation === DiffMatchPatch.DIFF_INSERT)
      for (let index = offset; index < offset + text.length; index += 1) {
        const pos = current.positions[index];
        if (pos < 0) continue;
        if (imageAt(index) !== null) {
          marks.addedImages.push({ from: pos, to: pos + 1 });
          continue;
        }
        const last = marks.added[marks.added.length - 1];
        if (last && last.to === pos) last.to = pos + 1;
        else marks.added.push({ from: pos, to: pos + 1 });
      }
    offset += text.length;
  }
  return marks;
};

/**
 * Finds the block boundary a removed block is drawn at, so it stands between whole blocks: before a
 * list item, not inside it above its paragraph.
 *
 * @param doc - The current document.
 * @param line - Content start of a textblock, or a top-level key image's position.
 * @param after - Whether the boundary is after the textblock rather than before it.
 * @returns The position before the outermost node the textblock opens (after the outermost node it
 *   closes when `after`); the image's own position, or past it when `after`.
 */
const blockBoundary = (
  doc: ProseMirrorNode,
  line: number,
  after: boolean,
): number => {
  const $line = doc.resolve(line);
  if ($line.depth === 0)
    return after ? line + (doc.nodeAt(line)?.nodeSize ?? 0) : line;
  let { depth } = $line;
  while (
    depth > 1 &&
    $line.index(depth - 1) ===
      (after ? $line.node(depth - 1).childCount - 1 : 0)
  )
    depth -= 1;
  return after ? $line.after(depth) : $line.before(depth);
};

/**
 * Compares a document with its baseline: the text and key images as blocks, then the caption of
 * every image kept on both sides on its own.
 *
 * @param baseline - The baseline document.
 * @param current - The current document.
 * @returns Every change; an added image spans its whole node, a removed one carries its old caption.
 */
export const diffDocuments = (
  baseline: ProseMirrorNode,
  current: ProseMirrorNode,
): DiffMarks => {
  const tokens = new ImageTokens();
  const before = flattenDocument(baseline, tokens);
  const after = flattenDocument(current, tokens);
  const marks = diffMarks(before.text, after, tokens, (line, end) =>
    blockBoundary(current, line, end),
  );
  marks.addedImages = marks.addedImages.map(({ from }) => ({
    from,
    to: from + (current.nodeAt(from)?.nodeSize ?? 1),
  }));
  const addedAt = new Set(marks.addedImages.map(({ from }) => from));
  marks.removedImages = marks.removedImages.map((image) => ({
    ...image,
    caption: before.images.get(image.id)?.caption.text ?? "",
  }));
  for (const [id, image] of after.images) {
    const old = before.images.get(id);
    // An image moved or added carries its caption with it; only one standing still compares it.
    if (!old || addedAt.has(image.pos)) continue;
    // A caption is one line: what it lost is struck inside it, never drawn as a block.
    const caption = diffMarks(old.caption.text, image.caption);
    marks.added.push(...caption.added);
    marks.removed.push(...caption.removed, ...caption.removedBlocks);
  }
  return marks;
};

/** State of the diff plugin. */
interface DiffState {
  shown: boolean;
  /** The baseline document, or `null` before a baseline is set. */
  baseline: ProseMirrorNode | null;
}

/** Meta a transaction carries to change the diff. */
type DiffMeta = { toggle: true } | { baseline: ProseMirrorNode | null };

/** Key of the diff plugin. */
export const DIFF_KEY = new PluginKey<DiffState>("diff");

/**
 * @param state - Editor state.
 * @returns Whether the diff is shown.
 */
export const isDiffShown = (state: EditorState): boolean =>
  Boolean(DIFF_KEY.getState(state)?.shown);

/** Options of {@link Diff}. */
export interface DiffOptions {
  /** Class of inserted text. */
  addedClassName: string;
  /** Class of the widget showing deleted text. */
  removedClassName: string;
  /** Class of an inserted key image node (the picture ringed, the caption tinted). */
  addedImageClassName: string;
  /** Class of the ghost of a removed key image. */
  removedImageClassName: string;
  /**
   * @param id - A key image id.
   * @returns The URL of its picture; `undefined` while unknown (the ghost then shows an empty frame).
   */
  imageUrlOf: (id: string) => string | undefined;
}

/**
 * Builds the ghost of a removed key image: a figure with the picture and caption it had, kept out of
 * editing and selection.
 *
 * @param className - Class of the ghost.
 * @param url - URL of the picture, if known.
 * @param caption - The caption it had.
 * @returns The figure.
 */
const ghostOf = (
  className: string,
  url: string | undefined,
  caption: string,
): HTMLElement => {
  const figure = document.createElement("figure");
  figure.className = className;
  figure.dataset.diff = "removed";
  figure.dataset.diffGhost = "";
  figure.contentEditable = "false";
  const picture = document.createElement(url ? "img" : "div");
  if (picture instanceof HTMLImageElement && url) {
    picture.src = url;
    picture.alt = "";
    picture.draggable = false;
  }
  figure.append(picture);
  if (caption) {
    const text = document.createElement("figcaption");
    text.textContent = caption;
    figure.append(text);
  }
  return figure;
};

/**
 * Builds the ghost of whole blocks removed at one boundary: a paragraph per block, in body type, its
 * text struck like removed text; kept out of editing and selection.
 *
 * @param className - Class of the struck text.
 * @param texts - The removed blocks' text, in document order.
 * @returns The ghost, one block standing between the blocks around it.
 */
const blockGhostOf = (className: string, texts: string[]): HTMLElement => {
  const ghost = document.createElement("div");
  ghost.dataset.diff = "removed";
  ghost.dataset.diffGhost = "";
  ghost.contentEditable = "false";
  for (const text of texts) {
    const paragraph = document.createElement("p");
    const struck = document.createElement("del");
    struck.className = className;
    struck.textContent = text;
    paragraph.append(struck);
    ghost.append(paragraph);
  }
  return ghost;
};

/** The extension, with commands `setDiffBaseline` and `toggleDiff`. */
export const Diff = Extension.create<DiffOptions>({
  name: "diff",
  addOptions: () => ({
    addedClassName: "",
    removedClassName: "",
    addedImageClassName: "",
    removedImageClassName: "",
    imageUrlOf: () => undefined,
  }),
  addProseMirrorPlugins() {
    const {
      addedClassName,
      removedClassName,
      addedImageClassName,
      removedImageClassName,
      imageUrlOf,
    } = this.options;
    let cache: {
      doc: ProseMirrorNode;
      baseline: ProseMirrorNode;
      set: DecorationSet;
    } | null = null;
    return [
      new Plugin<DiffState>({
        key: DIFF_KEY,
        state: {
          init: () => ({ shown: false, baseline: null }),
          apply: (tr, value) => {
            const meta = tr.getMeta(DIFF_KEY) as DiffMeta | undefined;
            if (!meta) return value;
            if ("toggle" in meta) return { ...value, shown: !value.shown };
            return { ...value, baseline: meta.baseline };
          },
        },
        props: {
          decorations: (state) => {
            const diff = DIFF_KEY.getState(state);
            if (!diff?.shown || diff.baseline === null) return null;
            if (cache?.doc === state.doc && cache.baseline === diff.baseline)
              return cache.set;
            const marks = diffDocuments(diff.baseline, state.doc);
            // Blocks removed at one boundary make one ghost, so they keep their order.
            const removedBlocks = new Map<number, string[]>();
            for (const { pos, text } of marks.removedBlocks)
              removedBlocks.set(pos, [...(removedBlocks.get(pos) ?? []), text]);
            const set = DecorationSet.create(state.doc, [
              ...marks.added.map(({ from, to }) =>
                Decoration.inline(from, to, {
                  class: addedClassName,
                  "data-diff": "added",
                }),
              ),
              ...marks.addedImages.map(({ from, to }) =>
                Decoration.node(from, to, {
                  class: addedImageClassName,
                  "data-diff": "added",
                }),
              ),
              ...marks.removed.map(({ pos, text }) =>
                Decoration.widget(
                  pos,
                  () => {
                    const element = document.createElement("del");
                    element.className = removedClassName;
                    element.dataset.diff = "removed";
                    element.textContent = text;
                    element.contentEditable = "false";
                    return element;
                  },
                  {
                    side: -1,
                    ignoreSelection: true,
                    key: `removed:${pos}:${text}`,
                  },
                ),
              ),
              ...[...removedBlocks].map(([pos, texts]) =>
                Decoration.widget(
                  pos,
                  () => blockGhostOf(removedClassName, texts),
                  {
                    side: -1,
                    ignoreSelection: true,
                    key: `removed-block:${pos}:${texts.join("\n")}`,
                  },
                ),
              ),
              ...marks.removedImages.map(({ pos, id, caption }) => {
                const url = imageUrlOf(id);
                return Decoration.widget(
                  pos,
                  () => ghostOf(removedImageClassName, url, caption),
                  {
                    side: -1,
                    ignoreSelection: true,
                    key: `removed-image:${id}:${url ?? ""}:${caption}`,
                  },
                );
              }),
            ]);
            cache = { doc: state.doc, baseline: diff.baseline, set };
            return set;
          },
        },
      }),
    ];
  },
  addCommands: () => ({
    setDiffBaseline:
      (baseline: DocumentNode | null) =>
      ({ tr, state, dispatch }) => {
        if (dispatch)
          tr.setMeta(DIFF_KEY, {
            baseline: baseline ? state.schema.nodeFromJSON(baseline) : null,
          });
        return true;
      },
    toggleDiff:
      () =>
      ({ tr, dispatch }) => {
        if (dispatch) tr.setMeta(DIFF_KEY, { toggle: true });
        return true;
      },
  }),
});

declare module "@tiptap/core" {
  interface Commands<ReturnType> {
    diff: {
      /** Sets the document the changes are measured against (`null` clears it). */
      setDiffBaseline: (baseline: DocumentNode | null) => ReturnType;
      /** Shows or hides the changes. */
      toggleDiff: () => ReturnType;
    };
  }
}
