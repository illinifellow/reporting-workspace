/**
 * Key images in the report's diff are compared as whole blocks by their id. Catches an added image
 * left unmarked, a removed one that leaves no ghost, a moved one marked as unchanged, a caption
 * merged into the text around it (the caption marked as added next to struck neighbouring text), and
 * a caption edit on a kept image that goes unmarked.
 */
import { getSchema } from "@tiptap/core";
import type { Node as ProseMirrorNode } from "@tiptap/pm/model";
import StarterKit from "@tiptap/starter-kit";
import { diffDocuments } from "@/modules/report/editor/diff";
import { Caption, KeyImage } from "@/modules/report/editor/keyImageNode";

const schema = getSchema([
  StarterKit.configure({ dropcursor: false, link: false }),
  Caption,
  KeyImage,
]);

const FIRST = "01a28540-ccfb-710e-a2af-8f2b743e25c9";
const SECOND = "01a28540-ccfb-710e-a2af-8f2b743e25ca";

type Block = string | { image: string; caption: string };

const documentOf = (...blocks: Block[]): ProseMirrorNode =>
  schema.nodeFromJSON({
    type: "doc",
    content: blocks.map((block) =>
      typeof block === "string"
        ? {
            type: "paragraph",
            ...(block ? { content: [{ type: "text", text: block }] } : {}),
          }
        : {
            type: "keyImage",
            attrs: { id: block.image },
            content: [
              {
                type: "caption",
                ...(block.caption
                  ? { content: [{ type: "text", text: block.caption }] }
                  : {}),
              },
            ],
          },
    ),
  });

/** Position of the key image with this id in a document. */
const imagePos = (doc: ProseMirrorNode, id: string): number => {
  let found = -1;
  doc.forEach((child, pos) => {
    if (child.attrs.id === id) found = pos;
  });
  return found;
};

/** Index of the top-level block starting at a position (the boundary a widget sits on). */
const blockIndexAt = (doc: ProseMirrorNode, pos: number): number => {
  let found = doc.childCount;
  doc.forEach((_, start, index) => {
    if (start === pos) found = index;
  });
  return found;
};

const CAPTION = "SAG T2, right parasagittal, prior Mar 13, 2020";

describe("key images in the diff", () => {
  // The owner's case: removed text next to a new image must not swallow its caption.
  it("marks an added image as one node and keeps its caption out of the text diff", () => {
    const baseline = documentOf("Technique.", "MRI CSPINE W/O hx r", "End.");
    const current = documentOf(
      "Technique.",
      { image: FIRST, caption: CAPTION },
      "End.",
    );
    const marks = diffDocuments(baseline, current);
    const pos = imagePos(current, FIRST);
    expect(marks.addedImages).toEqual([
      { from: pos, to: pos + current.nodeAt(pos)!.nodeSize },
    ]);
    expect(marks.added).toEqual([]);
    expect(marks.removed).toEqual([]);
    // The paragraph the image took the place of is a block of its own, before the image.
    expect(marks.removedBlocks).toEqual([{ pos, text: "MRI CSPINE W/O hx r" }]);
    expect(marks.removedImages).toEqual([]);
  });

  it("shows a removed image as a ghost at its old place, with its caption", () => {
    const baseline = documentOf(
      "Technique.",
      { image: FIRST, caption: CAPTION },
      "Findings.",
    );
    const current = documentOf("Technique.", "Findings.");
    const marks = diffDocuments(baseline, current);
    expect(marks.removedImages).toHaveLength(1);
    expect(marks.removedImages[0]).toMatchObject({
      id: FIRST,
      caption: CAPTION,
    });
    // The ghost sits on the boundary before "Findings.", where the image stood.
    expect(blockIndexAt(current, marks.removedImages[0].pos)).toBe(1);
    expect(marks.removed).toEqual([]);
    expect(marks.added).toEqual([]);
    expect(marks.addedImages).toEqual([]);
  });

  it("puts the ghost of a last image at the end of the document", () => {
    const baseline = documentOf("Technique.", { image: FIRST, caption: "" });
    const current = documentOf("Technique.");
    const [ghost] = diffDocuments(baseline, current).removedImages;
    expect(ghost.pos).toBe(current.content.size);
  });

  it("marks a moved image removed at the old place and added at the new", () => {
    const image = { image: FIRST, caption: CAPTION };
    const baseline = documentOf(image, "Technique is routine.", "Findings.");
    const current = documentOf("Technique is routine.", "Findings.", image);
    const marks = diffDocuments(baseline, current);
    expect(marks.removedImages).toHaveLength(1);
    expect(blockIndexAt(current, marks.removedImages[0].pos)).toBe(0);
    expect(marks.addedImages).toHaveLength(1);
    expect(marks.addedImages[0].from).toBe(imagePos(current, FIRST));
    expect(marks.added).toEqual([]);
    expect(marks.removed).toEqual([]);
  });

  it("tells two images apart by id", () => {
    const baseline = documentOf("A.", { image: FIRST, caption: "one" });
    const current = documentOf("A.", { image: SECOND, caption: "one" });
    const marks = diffDocuments(baseline, current);
    expect(marks.removedImages.map(({ id }) => id)).toEqual([FIRST]);
    expect(marks.addedImages[0].from).toBe(imagePos(current, SECOND));
  });

  it("diffs the caption of a kept image on its own", () => {
    const baseline = documentOf("A.", { image: FIRST, caption: "SAG T2" });
    const current = documentOf("A.", {
      image: FIRST,
      caption: "SAG T2, right",
    });
    const marks = diffDocuments(baseline, current);
    expect(marks.addedImages).toEqual([]);
    expect(marks.removedImages).toEqual([]);
    expect(
      marks.added.map(({ from, to }) => current.textBetween(from, to)),
    ).toEqual([", right"]);
    // The marks stay inside the caption.
    const pos = imagePos(current, FIRST);
    const end = pos + current.nodeAt(pos)!.nodeSize;
    for (const { from, to } of marks.added) {
      expect(from).toBeGreaterThan(pos);
      expect(to).toBeLessThan(end);
    }
  });

  it("anchors text removed beside an image inside the text, never on the image", () => {
    const baseline = documentOf("Alpha beta.", { image: FIRST, caption: "c" });
    const current = documentOf("Alpha.", { image: FIRST, caption: "c" });
    const marks = diffDocuments(baseline, current);
    expect(marks.removed).toHaveLength(1);
    expect(marks.removed[0].pos).toBeLessThan(imagePos(current, FIRST));
    expect(marks.addedImages).toEqual([]);
    expect(marks.removedImages).toEqual([]);
  });

  it("finds nothing when images and text are unchanged", () => {
    const doc = () =>
      documentOf("A.", { image: FIRST, caption: CAPTION }, "B.");
    expect(diffDocuments(doc(), doc())).toEqual({
      added: [],
      removed: [],
      removedBlocks: [],
      addedImages: [],
      removedImages: [],
    });
  });
});
