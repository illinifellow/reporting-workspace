/**
 * The laterality check on sample sentences: each rule fires on the phrasing radiologists use and
 * stays quiet on consistent reports. Breaks if a left/right slip between Findings and Conclusion goes
 * unflagged, the quick fix targets the wrong words, or consistent text raises remarks.
 */
import { analyzeLaterality, levelsIn } from "@/modules/laterality/analyze";
import type { DocumentNode } from "@/modules/report/schema";

const paragraph = (text: string): DocumentNode => ({
  type: "paragraph",
  content: [{ type: "text", text }],
});

const heading = (text: string): DocumentNode => ({
  type: "heading",
  attrs: { level: 2 },
  content: [{ type: "text", text }],
});

const keyImage = (caption: string): DocumentNode => ({
  type: "keyImage",
  attrs: { id: "01936b2e-1f2a-7c3d-8e4f-5a6b7c8d9e0a" },
  content: [{ type: "caption", content: [{ type: "text", text: caption }] }],
});

const doc = (...content: DocumentNode[]): DocumentNode => ({
  type: "doc",
  content,
});

const rulesOf = (document: DocumentNode, clinicalHistory = "") =>
  analyzeLaterality({ document, clinicalHistory }).map((issue) => issue.rule);

describe("levels", () => {
  it("reads Sag T2 and T2-weighted as the sequence, not a thoracic level", () => {
    expect(
      levelsIn("Sag T2, image 7/15; T2-weighted images; T2 vertebral body"),
    ).toEqual(["T2"]);
  });

  it("normalizes the ways a level is written", () => {
    expect(levelsIn("L4–5, L4/L5, L5-S1 and T12")).toEqual([
      "L4-L5",
      "L4-L5",
      "L5-S1",
      "T12",
    ]);
  });
});

describe("analyzeLaterality", () => {
  it("flags a Conclusion side that contradicts Findings and offers the fix", () => {
    const document = doc(
      heading("Findings"),
      paragraph(
        "L4–L5: broad-based disc bulge with mild right foraminal narrowing.",
      ),
      heading("Conclusion"),
      paragraph("Mild left foraminal narrowing at L4-L5."),
    );
    const issues = analyzeLaterality({ document });
    expect(issues).toHaveLength(1);
    expect(issues[0]).toMatchObject({
      rule: "findingsConclusion",
      blockIndex: 3,
      quote: "left foraminal",
      fix: { replacement: "right foraminal" },
    });
  });

  it("keeps the capital letter when the fix replaces a sentence-opening side", () => {
    const issues = analyzeLaterality({
      document: doc(
        heading("Findings"),
        paragraph("At L5-S1 there is right paracentral protrusion."),
        heading("Impression"),
        paragraph("L5-S1: Left paracentral protrusion."),
      ),
    });
    expect(issues[0].fix?.replacement).toBe("Right paracentral");
  });

  it("stays quiet on a consistent report", () => {
    expect(
      rulesOf(
        doc(
          paragraph(
            "Clinical history. Low back pain radiating to the right leg.",
          ),
          heading("Findings"),
          paragraph("L4–L5: mild right foraminal narrowing."),
          heading("Conclusion"),
          paragraph("Mild right foraminal narrowing at L4–L5."),
        ),
      ),
    ).toEqual([]);
  });

  it("flags bilateral in Findings against one side in Conclusion", () => {
    expect(
      rulesOf(
        doc(
          heading("Findings"),
          paragraph("L5-S1: bilateral facet arthropathy."),
          heading("Conclusion"),
          paragraph("Right facet arthropathy at L5-S1."),
        ),
      ),
    ).toEqual(["bilateralMismatch"]);
  });

  it("flags one clause that gives both sides, but not 'left and right'", () => {
    expect(
      rulesOf(
        doc(
          heading("Findings"),
          paragraph(
            "L4-L5: right foraminal narrowing with left foraminal predominance.",
          ),
        ),
      ),
    ).toEqual(["sentenceContradiction"]);
    expect(
      rulesOf(
        doc(
          heading("Findings"),
          paragraph("L4-L5: left and right foraminal narrowing."),
        ),
      ),
    ).toEqual([]);
    // Two sides with their own severities, joined by "and", describe both sides.
    expect(
      rulesOf(
        doc(
          heading("Findings"),
          paragraph(
            "C2-3: moderate right and mild-moderate left foraminal stenosis.",
          ),
          paragraph(
            "C3-4: left foraminal uncovertebral osteophyte, small right foraminal disc-osteophyte complex.",
          ),
        ),
      ),
    ).toEqual([]);
  });

  it("flags a caption whose side disagrees with the text next to the image", () => {
    expect(
      rulesOf(
        doc(
          heading("Findings"),
          paragraph("L4–L5: left foraminal narrowing."),
          keyImage("Sag T2, right parasagittal, L4-L5, image 7/15"),
        ),
      ),
    ).toEqual(["captionText"]);
  });

  it("notes a clinical history side the report never mentions", () => {
    const issues = analyzeLaterality({
      document: doc(
        heading("Findings"),
        paragraph("L4-L5: mild disc bulge without canal stenosis."),
      ),
      clinicalHistory: "Pain radiating to the left leg for six weeks.",
    });
    expect(issues.map((issue) => [issue.rule, issue.severity])).toEqual([
      ["historyNotAddressed", "info"],
    ]);
  });
});
