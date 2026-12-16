/**
 * The client validator: the server's sign checks shown before Sign, and our own non-blocking
 * warnings about key images. Breaks if a report the server would refuse looks signable, or if an
 * image without caption or explanation goes unnoticed.
 */
import type { DocumentNode } from "@/modules/report/schema";
import { validateReport } from "@/modules/validator";

const paragraph = (text: string): DocumentNode => ({
  type: "paragraph",
  content: text ? [{ type: "text", text }] : undefined,
});

const heading = (text: string): DocumentNode => ({
  type: "heading",
  attrs: { level: 2 },
  content: [{ type: "text", text }],
});

const keyImage = (caption: string): DocumentNode => ({
  type: "keyImage",
  attrs: { id: "01936b2e-1f2a-7c3d-8e4f-5a6b7c8d9e0a" },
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

const complete = (...middle: DocumentNode[]) =>
  doc(
    heading("History"),
    paragraph("Low back pain."),
    heading("Findings"),
    ...middle,
    heading("Conclusion"),
    paragraph("Mild degenerative change."),
  );

describe("validateReport", () => {
  it("lets images placed together share the text around them", () => {
    expect(
      validateReport(
        complete(
          paragraph("L4-L5 bulge."),
          keyImage("Sag T2"),
          keyImage("Ax T2"),
        ),
      ).warnings,
    ).toEqual([]);
  });

  it("passes a complete report with an explained, captioned image", () => {
    expect(
      validateReport(complete(paragraph("L4-L5 bulge."), keyImage("Sag T2"))),
    ).toEqual({ errors: [], warnings: [] });
  });

  it("blocks a report with an empty Conclusion, as the server does", () => {
    const result = validateReport(
      doc(heading("History"), paragraph("Pain."), heading("Conclusion")),
    );
    expect(result.errors.map((issue) => issue.code)).toEqual([
      "IMPRESSION_EMPTY",
    ]);
  });

  it("warns about an image without caption and without text around it", () => {
    const result = validateReport(complete(keyImage("")));
    expect(result.errors).toEqual([]);
    expect(result.warnings.map((warning) => warning.code)).toEqual([
      "captionEmpty",
      "imageWithoutText",
    ]);
  });
});
