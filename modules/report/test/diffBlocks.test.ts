/**
 * Whole blocks removed or added since the baseline are shown as blocks of their own in the report's
 * diff. Catches a removed paragraph glued onto the end of the heading before it (struck text in the
 * heading's line and type), a removed heading or list item merged into a neighbour's line, a ghost
 * drawn inside a list item above its paragraph, and an added paragraph left unmarked or reported as
 * a removal.
 */
import { getSchema } from "@tiptap/core";
import type { Node as ProseMirrorNode } from "@tiptap/pm/model";
import StarterKit from "@tiptap/starter-kit";
import { diffDocuments } from "@/modules/report/editor/diff";

const schema = getSchema([
  StarterKit.configure({ dropcursor: false, link: false }),
]);

type Block = string | { heading: string } | { list: string[] };

const paragraphOf = (text: string) => ({
  type: "paragraph",
  ...(text ? { content: [{ type: "text", text }] } : {}),
});

const documentOf = (...blocks: Block[]): ProseMirrorNode =>
  schema.nodeFromJSON({
    type: "doc",
    content: blocks.map((block) => {
      if (typeof block === "string") return paragraphOf(block);
      if ("heading" in block)
        return {
          type: "heading",
          attrs: { level: 2 },
          content: [{ type: "text", text: block.heading }],
        };
      return {
        type: "bulletList",
        content: block.list.map((item) => ({
          type: "listItem",
          content: [paragraphOf(item)],
        })),
      };
    }),
  });

/** Position before the top-level block at an index (the content size past the last). */
const boundaryAt = (doc: ProseMirrorNode, index: number): number => {
  let found = doc.content.size;
  doc.forEach((_, pos, at) => {
    if (at === index) found = pos;
  });
  return found;
};

describe("whole blocks in the diff", () => {
  // The owner's case: the struck paragraph read as part of the heading, "HISTORYMRI CSPINE W/O HX R".
  it("shows a paragraph removed after a heading as its own block, never on the heading's line", () => {
    const baseline = documentOf(
      { heading: "HISTORY" },
      "MRI CSPINE W/O HX R",
      { heading: "TECHNIQUE" },
      "Sagittal and axial images.",
    );
    const current = documentOf(
      { heading: "HISTORY" },
      { heading: "TECHNIQUE" },
      "Sagittal and axial images.",
    );
    const marks = diffDocuments(baseline, current);
    expect(marks.removed).toEqual([]);
    expect(marks.added).toEqual([]);
    // On the boundary between the two headings, outside both.
    expect(marks.removedBlocks).toEqual([
      { pos: boundaryAt(current, 1), text: "MRI CSPINE W/O HX R" },
    ]);
  });

  it("shows a removed last paragraph after the last block", () => {
    const baseline = documentOf({ heading: "HISTORY" }, "MRI CSPINE W/O HX R");
    const current = documentOf({ heading: "HISTORY" });
    expect(diffDocuments(baseline, current).removedBlocks).toEqual([
      { pos: current.content.size, text: "MRI CSPINE W/O HX R" },
    ]);
  });

  it("shows a removed heading as its own block where it stood", () => {
    const baseline = documentOf(
      "Neck pain.",
      { heading: "TECHNIQUE" },
      "Sagittal images.",
    );
    const current = documentOf("Neck pain.", "Sagittal images.");
    const marks = diffDocuments(baseline, current);
    expect(marks.removed).toEqual([]);
    expect(marks.removedBlocks).toEqual([
      { pos: boundaryAt(current, 1), text: "TECHNIQUE" },
    ]);
  });

  it("shows a removed list item between the items, not inside the next one", () => {
    const baseline = documentOf({
      list: ["C3-4: normal.", "C4-5: bulge.", "C5-6: normal."],
    });
    const current = documentOf({ list: ["C3-4: normal.", "C5-6: normal."] });
    const marks = diffDocuments(baseline, current);
    expect(marks.removed).toEqual([]);
    const list = current.child(0);
    // Inside the list, on the boundary before the second item.
    const secondItem = 1 + list.child(0).nodeSize;
    expect(marks.removedBlocks).toEqual([
      { pos: secondItem, text: "C4-5: bulge." },
    ]);
    expect(current.resolve(secondItem).parent.type.name).toBe("bulletList");
  });

  it("keeps several removed blocks in their order at one boundary", () => {
    const baseline = documentOf("A.", "First gone.", "Second gone.", "B.");
    const current = documentOf("A.", "B.");
    expect(
      diffDocuments(baseline, current).removedBlocks.map(({ text }) => text),
    ).toEqual(["First gone.", "Second gone."]);
  });

  it("keeps a change inside a kept block inline", () => {
    const baseline = documentOf({ heading: "HISTORY" }, "Neck pain, left.");
    const current = documentOf({ heading: "HISTORY" }, "Neck pain.");
    const marks = diffDocuments(baseline, current);
    expect(marks.removedBlocks).toEqual([]);
    expect(marks.removed.map(({ text }) => text)).toEqual([", left"]);
    // Inside the paragraph, never at the heading.
    expect(marks.removed[0].pos).toBeGreaterThan(boundaryAt(current, 1));
  });

  it("strikes the end of a line inside that line, not at the start of the next block", () => {
    const baseline = documentOf("Neck pain, left.", { heading: "TECHNIQUE" });
    const current = documentOf("Neck pain", { heading: "TECHNIQUE" });
    const [run] = diffDocuments(baseline, current).removed;
    expect(run.pos).toBeLessThan(boundaryAt(current, 1));
  });

  it("marks an added paragraph as added text in its own block, with nothing removed", () => {
    const baseline = documentOf(
      { heading: "HISTORY" },
      { heading: "TECHNIQUE" },
    );
    const current = documentOf({ heading: "HISTORY" }, "MRI CSPINE W/O HX R", {
      heading: "TECHNIQUE",
    });
    const marks = diffDocuments(baseline, current);
    expect(marks.removed).toEqual([]);
    expect(marks.removedBlocks).toEqual([]);
    expect(
      marks.added.map(({ from, to }) => current.textBetween(from, to)),
    ).toEqual(["MRI CSPINE W/O HX R"]);
    const start = boundaryAt(current, 1);
    expect(marks.added[0].from).toBe(start + 1);
  });
});
