/**
 * Captions of key images: the template fills what the frame tells and drops what it does not.
 * Breaks if an unknown level or side leaves a blank or a stray separator, a prior loses its date,
 * or a series without a description gets no name.
 */
import { buildCaption, formatStudyDate } from "@/modules/caption";

const TARGET = {
  seriesDescription: "Sag T2",
  plane: "sagittal" as const,
  imageIndex: 7,
  imageCount: 15,
  studyDate: "20241102",
  isPrior: false,
};

describe("key image captions", () => {
  it("writes series, side, level and image number in the configured order", () => {
    expect(buildCaption({ ...TARGET, side: "right", level: "L4-L5" })).toBe(
      "Sag T2, right parasagittal, L4-L5, image 7/15",
    );
  });

  it("drops parts the frame does not know", () => {
    expect(buildCaption(TARGET)).toBe("Sag T2, image 7/15");
  });

  it("marks a prior with its study date", () => {
    expect(
      buildCaption({ ...TARGET, isPrior: true, studyDate: "20240302" }),
    ).toBe("Sag T2, image 7/15, prior Mar 2, 2024");
  });

  it("names a series without a description by its plane", () => {
    expect(
      buildCaption({ ...TARGET, seriesDescription: " ", plane: "axial" }),
    ).toBe("Ax, image 7/15");
  });

  it("keeps the caption inside the report's Latin-only set", () => {
    expect(buildCaption({ ...TARGET, seriesDescription: "Сагиттал T2" })).toBe(
      "T2, image 7/15",
    );
  });

  it("formats DICOM and ISO dates and leaves other text alone", () => {
    expect(formatStudyDate("2024-12-01")).toBe("Dec 1, 2024");
    expect(formatStudyDate("yesterday")).toBe("yesterday");
  });
});
