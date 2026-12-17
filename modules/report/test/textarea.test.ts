/**
 * The report editor's text aids: the length limits shared with the server, the counter's warning
 * levels and the changes drawn against a baseline version. Catches an editor that lets the text grow
 * past the limit the server refuses, a counter that warns at the wrong moment, and change marks that
 * land on the wrong characters.
 */
import { getSchema } from "@tiptap/core";
import StarterKit from "@tiptap/starter-kit";
import { fieldCounterLevel } from "@/components/field/area";
import { diffMarks, flattenDocument } from "@/modules/report/editor/diff";
import { Caption, KeyImage } from "@/modules/report/editor/keyImageNode";
import { breakingLimit, textLengthOf } from "@/modules/report/editor/textLimit";
import { DOCUMENT_CONFIG, inspectDocument } from "@/modules/report/schema";

const schema = getSchema([
  StarterKit.configure({ dropcursor: false, link: false }),
  Caption,
  KeyImage,
]);

const paragraphs = (...texts: string[]) => ({
  type: "doc",
  content: texts.map((text) => ({
    type: "paragraph",
    ...(text ? { content: [{ type: "text", text }] } : {}),
  })),
});

const nodeOf = (json: object) => schema.nodeFromJSON(json);

const LIMITS = { maxTextLength: 10, maxCaptionLength: 4 };

describe("text limit", () => {
  // The editor and the server must measure the same way, or a document the editor accepts is
  // refused on save.
  it("counts characters the way the server does", () => {
    const json = paragraphs("Spine", "", "normal.");
    const inspected = inspectDocument(json, null);
    expect(inspected.ok).toBe(true);
    expect(textLengthOf(nodeOf(json))).toBe("Spine".length + "normal.".length);
  });

  // The one limit lives in schema.yaml for both sides.
  it("reads the limit from the document schema", () => {
    expect(DOCUMENT_CONFIG.limits.maxTextLength).toBe(5000);
  });

  it("refuses a change that takes the text past the limit", () => {
    expect(
      breakingLimit(
        nodeOf(paragraphs("12345")),
        nodeOf(paragraphs("12345678901")),
        LIMITS,
      ),
    ).toBe("text");
    expect(
      breakingLimit(
        nodeOf(paragraphs("12345")),
        nodeOf(paragraphs("1234567890")),
        LIMITS,
      ),
    ).toBeNull();
  });

  // An over-long text (an old version) must stay editable towards the limit.
  it("lets an over-long text get shorter", () => {
    expect(
      breakingLimit(
        nodeOf(paragraphs("123456789012")),
        nodeOf(paragraphs("12345678901")),
        LIMITS,
      ),
    ).toBeNull();
  });

  it("refuses a caption past its own limit", () => {
    const withCaption = (caption: string) =>
      nodeOf({
        type: "doc",
        content: [
          {
            type: "keyImage",
            attrs: { id: "0190a0b0-0000-7000-8000-000000000001" },
            content: [
              { type: "caption", content: [{ type: "text", text: caption }] },
            ],
          },
        ],
      });
    expect(
      breakingLimit(withCaption("abc"), withCaption("abcde"), LIMITS),
    ).toBe("caption");
  });
});

describe("character counter", () => {
  // The reader must see the climb before the limit stops typing, and the stop itself.
  it("warns past two thirds and errs at the limit", () => {
    expect(fieldCounterLevel(3000, 5000)).toBe("normal");
    expect(fieldCounterLevel(3400, 5000)).toBe("warn");
    expect(fieldCounterLevel(5000, 5000)).toBe("error");
  });
});

describe("changes against a baseline", () => {
  // Marks must sit on the inserted characters' own positions, across blocks.
  it("marks inserted text at its document positions", () => {
    const current = nodeOf(paragraphs("Disc bulge.", "Mild stenosis."));
    const flat = flattenDocument(current);
    expect(flat.text).toBe("Disc bulge.\nMild stenosis.");
    const marks = diffMarks("Disc bulge.\nStenosis.", flat);
    const added = marks.added.map(({ from, to }) =>
      current.textBetween(from, to),
    );
    expect(added.join("|")).toContain("Mild");
  });

  it("anchors deleted text where it was taken from", () => {
    const current = nodeOf(paragraphs("No stenosis."));
    const marks = diffMarks("No severe stenosis.", flattenDocument(current));
    expect(marks.added).toEqual([]);
    expect(marks.removed).toHaveLength(1);
    expect(marks.removed[0].text).toBe("severe");
    expect(
      current.textBetween(marks.removed[0].pos, marks.removed[0].pos + 8),
    ).toBe("stenosis");
  });

  it("finds nothing in an unchanged text", () => {
    const current = nodeOf(paragraphs("Normal."));
    expect(diffMarks("Normal.", flattenDocument(current))).toEqual({
      added: [],
      removed: [],
      removedBlocks: [],
      addedImages: [],
      removedImages: [],
    });
  });
});
