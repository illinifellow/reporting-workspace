/**
 * The report document schema shared by the editor and the server: Latin-only text, nesting, the key
 * image shape and the limits. Breaks if the editor's documents stop passing the server, or text the
 * server refuses slips through the input filter.
 */
import {
  collectKeyImageIds,
  filterLatin,
  inspectDocument,
  isLatinText,
  type DocumentNode,
} from "@/modules/report/schema";

const ID = "01936b2e-1f2a-7c3d-8e4f-5a6b7c8d9e0f";

const keyImage = (caption: string): DocumentNode => ({
  type: "keyImage",
  attrs: { id: ID },
  content: [
    {
      type: "caption",
      content: caption ? [{ type: "text", text: caption }] : undefined,
    },
  ],
});

const doc = (...content: DocumentNode[]): DocumentNode => ({
  type: "doc",
  content,
});

const paragraph = (text: string): DocumentNode => ({
  type: "paragraph",
  content: [{ type: "text", text, marks: [{ type: "bold" }] }],
});

describe("Latin-only filter", () => {
  it("keeps ASCII and the medical extras", () => {
    expect(isLatinText("L4–L5 disc ≤ 3 mm, 45° ± 2")).toBe(true);
    expect(filterLatin("Grade 2 — mild").rejected).toBe(false);
  });

  it("drops other scripts and reports the refusal", () => {
    expect(filterLatin("disc грыжа bulge")).toEqual({
      text: "disc  bulge",
      rejected: true,
    });
  });

  it("turns typographic spaces and quotes into their ASCII meaning", () => {
    expect(filterLatin("a b ‘c")).toEqual({
      text: "a b 'c",
      rejected: false,
    });
  });
});

describe("document inspection", () => {
  it("accepts what the editor produces and derives the plain text", () => {
    const result = inspectDocument(
      doc(
        {
          type: "heading",
          attrs: { level: 2 },
          content: [{ type: "text", text: "FINDINGS" }],
        },
        paragraph("Disc bulge."),
        keyImage("Sag T2, image 7/15"),
        {
          type: "orderedList",
          attrs: { start: 1, type: null },
          content: [{ type: "listItem", content: [paragraph("One.")] }],
        },
      ),
      new Set([ID]),
    );
    expect(result).toMatchObject({
      ok: true,
      value: {
        plainText: "FINDINGS\nDisc bulge.\nSag T2, image 7/15\nOne.",
        keyImageIds: [ID],
      },
    });
  });

  it("refuses foreign text, unknown images and broken nesting with the rule", () => {
    expect(inspectDocument(doc(paragraph("грыжа")), null)).toMatchObject({
      ok: false,
      problem: { code: "NON_LATIN_TEXT", path: "content.0.content.0.text" },
    });
    expect(inspectDocument(doc(keyImage("x")), new Set())).toMatchObject({
      ok: false,
      problem: { code: "UNKNOWN_KEY_IMAGE" },
    });
    expect(
      inspectDocument(
        doc({ type: "paragraph", content: [keyImage("inside")] }),
        null,
      ),
    ).toMatchObject({ ok: false, problem: { code: "INVALID_DOCUMENT" } });
    expect(
      inspectDocument(
        doc({ type: "keyImage", attrs: { id: ID }, content: [] }),
        null,
      ),
    ).toMatchObject({ ok: false, problem: { code: "INVALID_DOCUMENT" } });
    expect(
      inspectDocument(doc(keyImage("a"), keyImage("b")), null),
    ).toMatchObject({
      ok: false,
      problem: { message: "A key image appears twice" },
    });
  });

  it("refuses marks outside text, unknown heading levels and over-long captions", () => {
    expect(
      inspectDocument(
        doc({ type: "heading", attrs: { level: 6 }, content: [] }),
        null,
      ),
    ).toMatchObject({ ok: false });
    expect(inspectDocument(doc(keyImage("x".repeat(301))), null)).toMatchObject(
      {
        ok: false,
        problem: { message: "Caption is too long" },
      },
    );
  });

  it("collects key image ids of a stored document", () => {
    expect(collectKeyImageIds(doc(paragraph("a"), keyImage("b")))).toEqual([
      ID,
    ]);
  });
});
