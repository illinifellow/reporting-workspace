/**
 * Rules of key image blocks on real editor states (the editor's own schema): moving, the
 * select-then-delete guard, "Set as caption", where a caret, a drop or no caret puts an image, and the
 * Latin-only guard on every transaction. Breaks if deleting text next to an image takes it along,
 * an image moves out of order, a caption is set from the wrong paragraph, a drop lands inside a
 * paragraph, a wrapped heading or a list item, a dragged image lands anywhere but a block boundary or
 * loses its caption, or foreign characters reach the document by any path.
 */
import { getSchema } from "@tiptap/core";
import type { Node as ProseMirrorNode } from "@tiptap/pm/model";
import { EditorState, NodeSelection, TextSelection } from "@tiptap/pm/state";
import StarterKit from "@tiptap/starter-kit";
import { Caption, KeyImage } from "@/modules/report/editor/keyImageNode";
import {
  captionBlockOf,
  dropBoundaryAt,
  keyImageFallbackPoint,
  keyImageIdsOf,
  keyImageInsertPoint,
  moveKeyImage,
  moveTopBlock,
  selectKeyImageBeforeDeleting,
  setSelectionAsCaption,
} from "@/modules/report/editor/keyImageRules";
import { filterTransactionText } from "@/modules/report/editor/latinFilter";

const schema = getSchema([
  StarterKit.configure({ dropcursor: false, link: false }),
  Caption,
  KeyImage,
]);

const image = (id: string, caption = "") => ({
  type: "keyImage",
  attrs: { id },
  content: [
    {
      type: "caption",
      ...(caption ? { content: [{ type: "text", text: caption }] } : {}),
    },
  ],
});

const paragraph = (text: string) => ({
  type: "paragraph",
  ...(text ? { content: [{ type: "text", text }] } : {}),
});

const stateOf = (...content: object[]) =>
  EditorState.create({
    schema,
    doc: schema.nodeFromJSON({ type: "doc", content }),
  });

/** Position at the start of the top-level block `index`, inside it. */
const startOf = (doc: ProseMirrorNode, index: number) => {
  let pos = 0;
  for (let child = 0; child < index; child += 1)
    pos += doc.child(child).nodeSize;
  return pos + 1;
};

const withCaret = (state: EditorState, pos: number) =>
  state.apply(state.tr.setSelection(TextSelection.create(state.doc, pos)));

const blocks = (state: EditorState) =>
  state.doc.content.content.map((node) =>
    node.type.name === "keyImage" ? `img:${node.attrs.id}` : node.textContent,
  );

describe("moving a key image", () => {
  it("moves the image one block up and down and keeps it selected", () => {
    const state = stateOf(paragraph("A"), image("x"), paragraph("B"));
    const selected = state.apply(
      state.tr.setSelection(NodeSelection.create(state.doc, 3)),
    );
    const up = selected.apply(moveKeyImage(selected, -1)!);
    expect(blocks(up)).toEqual(["img:x", "A", "B"]);
    expect(up.selection).toBeInstanceOf(NodeSelection);
    const down = up.apply(moveKeyImage(up, 1)!);
    const downAgain = down.apply(moveKeyImage(down, 1)!);
    expect(blocks(downAgain)).toEqual(["A", "B", "img:x"]);
    expect(moveKeyImage(downAgain, 1)).toBeNull();
  });

  it("moves the image whose caption holds the caret", () => {
    const state = stateOf(paragraph("A"), image("x", "cap"));
    const inCaption = withCaret(state, startOf(state.doc, 1) + 2);
    expect(blocks(inCaption.apply(moveKeyImage(inCaption, -1)!))).toEqual([
      "img:x",
      "A",
    ]);
  });
});

describe("deleting next to a key image", () => {
  it("selects the image on Backspace at the start of the block after it", () => {
    const state = stateOf(image("x"), paragraph("After"));
    const caret = withCaret(state, startOf(state.doc, 1));
    const tr = selectKeyImageBeforeDeleting(caret, "Backspace");
    expect(tr?.selection).toBeInstanceOf(NodeSelection);
    expect((tr?.selection as NodeSelection).node.attrs.id).toBe("x");
    expect(tr?.docChanged).toBe(false);
  });

  it("selects the image on Delete at the end of the block before it", () => {
    const state = stateOf(paragraph("Before"), image("x"));
    const caret = withCaret(state, startOf(state.doc, 0) + 6);
    expect(
      (
        selectKeyImageBeforeDeleting(caret, "Delete")
          ?.selection as NodeSelection
      ).node.attrs.id,
    ).toBe("x");
  });

  it("leaves ordinary deletion alone inside text", () => {
    const state = stateOf(image("x"), paragraph("After"));
    expect(
      selectKeyImageBeforeDeleting(
        withCaret(state, startOf(state.doc, 1) + 2),
        "Backspace",
      ),
    ).toBeNull();
  });

  it("never merges a caption out of its image", () => {
    const state = stateOf(paragraph("A"), image("x", "cap"));
    const tr = selectKeyImageBeforeDeleting(
      withCaret(state, startOf(state.doc, 1) + 1),
      "Backspace",
    );
    expect((tr?.selection as NodeSelection).node.type.name).toBe("keyImage");
  });
});

describe("Set as caption", () => {
  it("moves the selected text of the paragraph below an image into its caption", () => {
    const state = stateOf(image("x", "old"), paragraph("Disc bulge at L4"));
    const start = startOf(state.doc, 1);
    const selected = state.apply(
      state.tr.setSelection(TextSelection.create(state.doc, start, start + 10)),
    );
    expect(captionBlockOf(selected)).toBeNull();
    const after = selected.apply(setSelectionAsCaption(selected)!);
    expect(after.doc.child(0).textContent).toBe("Disc bulge");
    expect(after.doc.child(1).textContent).toBe(" at L4");
  });

  it("removes a paragraph whose whole text became the caption", () => {
    const state = stateOf(image("x"), paragraph("Whole"));
    const start = startOf(state.doc, 1);
    const selected = state.apply(
      state.tr.setSelection(TextSelection.create(state.doc, start, start + 5)),
    );
    expect(blocks(selected.apply(setSelectionAsCaption(selected)!))).toEqual([
      "img:x",
    ]);
  });

  it("explains why it cannot apply", () => {
    const state = stateOf(paragraph("A"), paragraph("B"), image("x"));
    expect(captionBlockOf(state)).toBe("captionEmpty");
    const start = startOf(state.doc, 1);
    expect(
      captionBlockOf(
        state.apply(
          state.tr.setSelection(
            TextSelection.create(state.doc, start, start + 1),
          ),
        ),
      ),
    ).toBe("captionNoImage");
    expect(
      captionBlockOf(
        state.apply(
          state.tr.setSelection(TextSelection.create(state.doc, 1, start + 1)),
        ),
      ),
    ).toBe("captionManyParagraphs");
  });
});

describe("where an image lands", () => {
  it("puts a drop before or after the block under the pointer, by its half", () => {
    const state = stateOf(paragraph("Alpha"), paragraph("Beta"));
    expect(dropBoundaryAt(state.doc, 2, false)).toBe(0);
    expect(dropBoundaryAt(state.doc, 2, true)).toBe(7);
    expect(dropBoundaryAt(state.doc, 9, false)).toBe(7);
    expect(dropBoundaryAt(state.doc, state.doc.content.size, false)).toBe(
      state.doc.content.size,
    );
  });

  it("never lands inside a wrapped heading, a paragraph or a list item", () => {
    const heading = {
      type: "heading",
      attrs: { level: 1 },
      content: [
        {
          type: "text",
          text: "A heading long enough to wrap over two visual lines of the column",
        },
      ],
    };
    const list = {
      type: "bulletList",
      content: [
        { type: "listItem", content: [paragraph("One"), paragraph("Two")] },
        { type: "listItem", content: [paragraph("Three")] },
      ],
    };
    const state = stateOf(heading, paragraph("Body text"), list, image("x"));
    const { doc } = state;
    const boundaries = new Set([0]);
    doc.forEach((_node, offset, index) => {
      boundaries.add(offset + doc.child(index).nodeSize);
    });
    for (let pos = 0; pos <= doc.content.size; pos += 1)
      for (const lowerHalf of [false, true]) {
        const boundary = dropBoundaryAt(doc, pos, lowerHalf);
        expect(boundaries.has(boundary)).toBe(true);
        expect(doc.resolve(boundary).depth).toBe(0);
      }
    // Anywhere in the heading's second visual line: before or after the whole heading.
    expect(dropBoundaryAt(doc, 40, false)).toBe(0);
    expect(dropBoundaryAt(doc, 40, true)).toBe(doc.child(0).nodeSize);
    // Between two paragraphs of one list item: around the whole list.
    const listStart = doc.child(0).nodeSize + doc.child(1).nodeSize;
    expect(dropBoundaryAt(doc, listStart + 7, true)).toBe(
      listStart + doc.child(2).nodeSize,
    );
  });

  it("splits a paragraph at a caret in its middle, goes around it at its edges", () => {
    const state = stateOf(paragraph("Alpha"), image("x"));
    expect(keyImageInsertPoint(withCaret(state, 3))).toEqual({
      pos: 3,
      split: true,
    });
    expect(keyImageInsertPoint(withCaret(state, 1))).toEqual({
      pos: 0,
      split: false,
    });
    expect(keyImageInsertPoint(withCaret(state, 6))).toEqual({
      pos: 7,
      split: false,
    });
    const inCaption = withCaret(state, startOf(state.doc, 1) + 1);
    expect(keyImageInsertPoint(inCaption).pos).toBe(state.doc.content.size);
  });

  it("lists image ids in document order", () => {
    expect(
      keyImageIdsOf(stateOf(image("a"), paragraph("t"), image("b")).doc),
    ).toEqual(["a", "b"]);
  });
});

describe("Latin-only guard", () => {
  it("removes foreign characters from inserted text, keeping marks and the rest", () => {
    const state = stateOf(paragraph("Disc"));
    const typed = state.tr.insertText(" грыжа bulge", 5);
    const after = state.apply(typed);
    const fix = filterTransactionText([typed], after.doc, after.tr);
    expect(fix).not.toBeNull();
    expect(after.apply(fix!).doc.textContent).toBe("Disc  bulge");
  });

  it("leaves allowed text untouched", () => {
    const state = stateOf(paragraph("Disc"));
    const typed = state.tr.insertText(" L4–L5 ≤ 3 mm", 5);
    const after = state.apply(typed);
    expect(filterTransactionText([typed], after.doc, after.tr)).toBeNull();
  });
});

describe("dragging a key image by its frame", () => {
  it("moves image and caption as one node to a block boundary and keeps it selected", () => {
    const state = stateOf(
      paragraph("A"),
      image("x", "Disc bulge"),
      paragraph("B"),
      paragraph("C"),
    );
    const from = startOf(state.doc, 1) - 1;
    const tr = moveTopBlock(state, from, state.doc.content.size);
    expect(tr).not.toBeNull();
    const after = state.apply(tr!);
    expect(blocks(after)).toEqual(["A", "B", "C", "img:x"]);
    expect(after.doc.lastChild?.textContent).toBe("Disc bulge");
    expect(after.selection).toBeInstanceOf(NodeSelection);
    const back = moveTopBlock(after, after.selection.from, 0);
    expect(blocks(after.apply(back!))).toEqual(["img:x", "A", "B", "C"]);
  });

  it("refuses a target inside a block and a drop where the image already is", () => {
    const state = stateOf(paragraph("Alpha"), image("x"), paragraph("Beta"));
    const from = state.doc.child(0).nodeSize;
    expect(moveTopBlock(state, from, 2)).toBeNull();
    expect(moveTopBlock(state, from, from)).toBeNull();
    expect(
      moveTopBlock(state, from, from + state.doc.child(1).nodeSize),
    ).toBeNull();
  });
});

describe("a key image without a caret goes after the Findings section", () => {
  const heading = (level: number, text: string) => ({
    type: "heading",
    attrs: { level },
    content: [{ type: "text", text }],
  });

  test("after the section's last block, its parts included", () => {
    const state = stateOf(
      heading(2, "Technique"),
      paragraph("sagittal"),
      heading(2, "Findings:"),
      paragraph("L4-L5 bulge"),
      heading(3, "Alignment"),
      paragraph("normal"),
      heading(2, "Impression"),
      paragraph("mild"),
    );
    let impressionAt = 0;
    state.doc.forEach((node, offset) => {
      if (node.textContent === "Impression") impressionAt = offset;
    });
    expect(keyImageFallbackPoint(state.doc, 2, "Findings")).toBe(impressionAt);
  });

  test("a report without the section takes it at its end", () => {
    const state = stateOf(heading(2, "Impression"), paragraph("mild"));
    expect(keyImageFallbackPoint(state.doc, 2, "Findings")).toBe(
      state.doc.content.size,
    );
  });

  test("a Findings section at the end takes it at the end", () => {
    const state = stateOf(heading(2, "findings"), paragraph("text"));
    expect(keyImageFallbackPoint(state.doc, 2, "Findings")).toBe(
      state.doc.content.size,
    );
  });
});
