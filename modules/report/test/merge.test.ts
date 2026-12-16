/**
 * Three-way merge of report documents: edits made in two windows from one version. Breaks if edits
 * that touch different places stop merging, overlapping edits get merged silently (a radiologist's
 * text lost), or key images are duplicated or dropped by a merge.
 */
import {
  compareTexts,
  keyImageIdsIn,
  mergeDocuments,
  plainTextOf,
} from "@/modules/report/merge";
import type { DocumentNode } from "@/modules/report/schema";

const IMAGE_A = "01936b2e-1f2a-7c3d-8e4f-5a6b7c8d9e0a";
const IMAGE_B = "01936b2e-1f2a-7c3d-8e4f-5a6b7c8d9e0b";

const paragraph = (text: string): DocumentNode => ({
  type: "paragraph",
  content: [{ type: "text", text }],
});

const heading = (text: string): DocumentNode => ({
  type: "heading",
  attrs: { level: 2 },
  content: [{ type: "text", text }],
});

const keyImage = (id: string, caption: string): DocumentNode => ({
  type: "keyImage",
  attrs: { id },
  content: [{ type: "caption", content: [{ type: "text", text: caption }] }],
});

const doc = (...content: DocumentNode[]): DocumentNode => ({
  type: "doc",
  content,
});

const FINDINGS =
  "L4-L5: broad-based disc bulge with mild right foraminal narrowing.";
const CONCLUSION = "Mild right foraminal narrowing at L4-L5.";

const base = doc(
  heading("Findings"),
  paragraph("Alignment is preserved."),
  paragraph(FINDINGS),
  heading("Conclusion"),
  paragraph(CONCLUSION),
);

describe("mergeDocuments", () => {
  it("merges edits made in different sections", () => {
    // The everyday case: one window edits Findings, the other Conclusion.
    const ours = doc(
      heading("Findings"),
      paragraph("Alignment is preserved. No spondylolisthesis."),
      paragraph(FINDINGS),
      heading("Conclusion"),
      paragraph(CONCLUSION),
    );
    const theirs = doc(
      heading("Findings"),
      paragraph("Alignment is preserved."),
      paragraph(FINDINGS),
      heading("Conclusion"),
      paragraph("Moderate right foraminal narrowing at L4-L5."),
    );
    const result = mergeDocuments(base, ours, theirs);
    expect(result.kind).toBe("clean");
    if (result.kind !== "clean") return;
    expect(plainTextOf(result.document)).toContain("No spondylolisthesis.");
    expect(plainTextOf(result.document)).toContain("Moderate right foraminal");
  });

  it("refuses edits of the same sentence", () => {
    // Both windows rewrote one phrase differently: silently picking one would lose text.
    const ours = doc(
      heading("Findings"),
      paragraph("Alignment is preserved."),
      paragraph(FINDINGS.replace("mild right", "moderate right")),
      heading("Conclusion"),
      paragraph(CONCLUSION),
    );
    const theirs = doc(
      heading("Findings"),
      paragraph("Alignment is preserved."),
      paragraph(FINDINGS.replace("mild right", "severe right")),
      heading("Conclusion"),
      paragraph(CONCLUSION),
    );
    expect(mergeDocuments(base, ours, theirs).kind).toBe("conflict");
  });

  it("takes the other side when only one side changed", () => {
    const changed = doc(heading("Findings"), paragraph("Normal study."));
    expect(mergeDocuments(base, base, changed)).toEqual({
      kind: "clean",
      document: changed,
    });
    expect(mergeDocuments(base, changed, base)).toEqual({
      kind: "clean",
      document: changed,
    });
  });

  it("keeps a key image added on one side and text edited on the other", () => {
    const ours = doc(
      heading("Findings"),
      paragraph("Alignment is preserved."),
      paragraph(FINDINGS),
      keyImage(IMAGE_A, "Sag T2, image 7/15"),
      heading("Conclusion"),
      paragraph(CONCLUSION),
    );
    const theirs = doc(
      heading("Findings"),
      paragraph("Alignment is preserved."),
      paragraph(FINDINGS),
      heading("Conclusion"),
      paragraph("No significant change from the prior study."),
    );
    const result = mergeDocuments(base, ours, theirs);
    expect(result.kind).toBe("clean");
    if (result.kind !== "clean") return;
    expect(keyImageIdsIn(result.document)).toEqual([IMAGE_A]);
    expect(plainTextOf(result.document)).toContain("No significant change");
  });

  it("refuses when both sides insert different images at one place", () => {
    // The structure conflicts; the merge must not invent an order of the two images.
    const ours = doc(
      heading("Findings"),
      paragraph("Alignment is preserved."),
      paragraph(FINDINGS),
      keyImage(IMAGE_A, "Sag T2"),
      heading("Conclusion"),
      paragraph(CONCLUSION),
    );
    const theirs = doc(
      heading("Findings"),
      paragraph("Alignment is preserved."),
      paragraph(FINDINGS),
      keyImage(IMAGE_B, "Ax T2"),
      heading("Conclusion"),
      paragraph(CONCLUSION),
    );
    expect(mergeDocuments(base, ours, theirs).kind).toBe("conflict");
  });

  it("never keeps an image one side removed", () => {
    const withImage = doc(
      paragraph("Alignment is preserved."),
      keyImage(IMAGE_A, "Sag T2"),
      paragraph(FINDINGS),
      paragraph(CONCLUSION),
    );
    const ours = doc(
      paragraph("Alignment is preserved."),
      paragraph(FINDINGS),
      paragraph(CONCLUSION),
    );
    const theirs = doc(
      paragraph("Alignment is preserved."),
      keyImage(IMAGE_A, "Sag T2"),
      paragraph(FINDINGS),
      paragraph("Mild narrowing."),
    );
    const result = mergeDocuments(withImage, ours, theirs);
    expect(result.kind).toBe("clean");
    if (result.kind !== "clean") return;
    expect(keyImageIdsIn(result.document)).toEqual([]);
    expect(plainTextOf(result.document)).toContain("Mild narrowing.");
  });
});

describe("compareTexts", () => {
  it("splits a change into removed and added runs", () => {
    const runs = compareTexts("mild narrowing", "moderate narrowing");
    expect(runs.map((run) => run.kind)).toEqual(
      expect.arrayContaining(["removed", "added", "equal"]),
    );
    expect(
      runs
        .filter((run) => run.kind !== "removed")
        .map((run) => run.text)
        .join(""),
    ).toBe("moderate narrowing");
  });
});
