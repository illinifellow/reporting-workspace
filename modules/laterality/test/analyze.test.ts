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
      fixes: [
        {
          label: "fix",
          blockIndex: 3,
          quote: "left foraminal",
          replacement: "right foraminal",
        },
      ],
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
    expect(issues[0].fixes?.[0].replacement).toBe("Right paracentral");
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

  it("puts the Findings side into the Conclusion phrase on a bilateral mismatch", () => {
    const toOneSide = analyzeLaterality({
      document: doc(
        heading("Findings"),
        paragraph("L5-S1: bilateral facet arthropathy."),
        heading("Conclusion"),
        paragraph("Right facet arthropathy at L5-S1."),
      ),
    });
    expect(toOneSide[0]).toMatchObject({
      rule: "bilateralMismatch",
      blockIndex: 3,
      quote: "Right facet",
      fixes: [{ quote: "Right facet", replacement: "Bilateral facet" }],
    });
    const toBilateral = analyzeLaterality({
      document: doc(
        heading("Findings"),
        paragraph("L5-S1: left facet arthropathy."),
        heading("Conclusion"),
        paragraph("Bilateral facet arthropathy at L5-S1."),
      ),
    });
    expect(toBilateral[0]).toMatchObject({
      quote: "Bilateral facet",
      fixes: [{ quote: "Bilateral facet", replacement: "Left facet" }],
    });
    // Findings giving both a side and bilateral leave the right answer open: no fix.
    const open = analyzeLaterality({
      document: doc(
        heading("Findings"),
        paragraph("L5-S1: bilateral facet arthropathy, worse left facet."),
        heading("Conclusion"),
        paragraph("Right facet arthropathy at L5-S1."),
      ),
    });
    expect(
      open.find((issue) => issue.rule === "bilateralMismatch")?.fixes,
    ).toBe(undefined);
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

  it("offers keep left and keep right for both sides in one clause", () => {
    const [issue] = analyzeLaterality({
      document: doc(
        heading("Findings"),
        paragraph(
          "L4-L5: right foraminal narrowing with left foraminal predominance.",
        ),
      ),
    });
    expect(issue.fixes).toEqual([
      {
        label: "keepLeft",
        blockIndex: 1,
        quote: "right foraminal narrowing with left",
        replacement: "left foraminal narrowing with left",
      },
      {
        label: "keepRight",
        blockIndex: 1,
        quote: "right foraminal narrowing with left",
        replacement: "right foraminal narrowing with right",
      },
    ]);
  });

  it("offers bilateral when the clause names the structure for each side", () => {
    const [issue] = analyzeLaterality({
      document: doc(
        heading("Findings"),
        paragraph("L4-L5: Right foraminal and left foraminal narrowing."),
      ),
    });
    expect(issue.fixes).toEqual([
      {
        label: "bilateral",
        blockIndex: 1,
        quote: "Right foraminal and left",
        replacement: "Bilateral",
      },
    ]);
  });

  it("gives the text next to a key image the image's side", () => {
    const [issue] = analyzeLaterality({
      document: doc(
        heading("Findings"),
        paragraph("L4–L5: left foraminal narrowing."),
        keyImage("Sag T2, right parasagittal, L4-L5, image 7/15"),
      ),
    });
    expect(issue.fixes).toEqual([
      {
        label: "fix",
        blockIndex: 1,
        quote: "left foraminal",
        replacement: "right foraminal",
      },
    ]);
  });

  it("leaves a caption level slip without a fix", () => {
    const [issue] = analyzeLaterality({
      document: doc(
        heading("Findings"),
        paragraph("L3–L4: left foraminal narrowing."),
        keyImage("Sag T2, left parasagittal, L5-S1, image 7/15"),
      ),
    });
    expect(issue.rule).toBe("captionText");
    expect(issue.fixes).toBeUndefined();
  });

  it("suggests a sentence on the history side after the last Conclusion sentence", () => {
    const [issue] = analyzeLaterality({
      document: doc(
        heading("Findings"),
        paragraph("L4-L5: mild disc bulge without canal stenosis."),
        heading("Conclusion"),
        paragraph("Mild degenerative change. No canal stenosis"),
      ),
      clinicalHistory: "Pain radiating to the left leg for six weeks.",
    });
    const phrase =
      "No left-sided neural compromise to account for the left-sided symptoms.";
    expect(issue.fixes).toEqual([
      {
        label: "mention",
        blockIndex: 3,
        quote: "No canal stenosis",
        replacement: `No canal stenosis. ${phrase}`,
        select: phrase,
      },
    ]);
  });
});
