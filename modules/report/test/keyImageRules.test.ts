/**
 * Rules of key image blocks on real editor states (the editor's own schema): moving, the
 * select-then-delete guard, "Set as caption", where a caret or a drop puts an image, and the
 * Latin-only guard on every transaction. Breaks if deleting text next to an image takes it along,
 * an image moves out of order, a caption is set from the wrong paragraph, a drop lands inside a
 * paragraph, or foreign characters reach the document by any path.
 */
import { getSchema } from "@tiptap/core";
import type { Node as ProseMirrorNode } from "@tiptap/pm/model";
import { EditorState, NodeSelection, TextSelection } from "@tiptap/pm/state";
import StarterKit from "@tiptap/starter-kit";
import { Caption, KeyImage } from "@/modules/report/editor/keyImageNode";
import {
  blockBoundaryNear,
  captionBlockOf,
  keyImageIdsOf,
  keyImageInsertPoint,
  moveKeyImage,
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
  it("puts a dropped frame on the nearest block boundary", () => {
    const state = stateOf(paragraph("Alpha"), paragraph("Beta"));
    expect(blockBoundaryNear(state.doc, 2)).toBe(0);
    expect(blockBoundaryNear(state.doc, 6)).toBe(7);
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
