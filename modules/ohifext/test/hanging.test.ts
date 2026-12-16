/**
 * The hanging plan: the reader's series order fills the grid first, the rest by series number.
 * Breaks if a sagittal T2 is not the first viewport by default, a T2* series passes for T2, an
 * empty series is hung, or a grid gets more display sets than it has viewports; a comparison breaks
 * if the prior's series leave the right column or rows pair series of different kinds; a spoken
 * "show the axial T2" breaks if it picks a series of another plane or weighting, or an empty one.
 */
import type { ViewerSeries } from "@/modules/ohifext/handle";
import {
  findSeries,
  namesWeighting,
  planComparison,
  planHanging,
} from "@/modules/ohifext/hanging";

const series = (
  description: string,
  plane: ViewerSeries["plane"],
  seriesNumber: number,
  imageCount = 15,
): ViewerSeries => ({
  studyInstanceUid: "1.1",
  seriesInstanceUid: `1.1.${seriesNumber}`,
  displaySetInstanceUid: `ds-${seriesNumber}`,
  description,
  seriesNumber,
  modality: "MR",
  imageCount,
  plane,
});

const STUDY = [
  series("Ax T2", "axial", 5),
  series("Sag T1 TSE", "sagittal", 2),
  series("Sag T2 TSE", "sagittal", 3),
  series("Sag STIR", "sagittal", 4),
  series("Localizer", "oblique", 1),
  series("Empty", "sagittal", 6, 0),
];

const ORDER = [
  { plane: "sagittal", weighting: "T2" },
  { plane: "sagittal", weighting: "T1" },
  { plane: "axial", weighting: "T2" },
] as const;

describe("namesWeighting", () => {
  it("matches the weighting as a word", () => {
    expect(namesWeighting("Sag T2 TSE", "T2")).toBe(true);
    expect(namesWeighting("sag_t2_fs", "T2")).toBe(true);
    expect(namesWeighting("T2* GRE", "T2")).toBe(false);
    expect(namesWeighting("T21", "T2")).toBe(false);
    expect(namesWeighting("Sag STIR", "STIR")).toBe(true);
  });
});

describe("planHanging", () => {
  it("hangs the ordered series first, then the rest by series number", () => {
    expect(planHanging(STUDY, { rows: 2, columns: 2 }, [...ORDER])).toEqual({
      rows: 2,
      columns: 2,
      displaySetInstanceUids: ["ds-3", "ds-2", "ds-5", "ds-1"],
    });
  });

  it("fills only as many viewports as the grid has", () => {
    expect(
      planHanging(STUDY, { rows: 1, columns: 2 }, [...ORDER])
        .displaySetInstanceUids,
    ).toEqual(["ds-3", "ds-2"]);
  });

  it("leaves viewports empty when the study has fewer series", () => {
    expect(
      planHanging([series("Sag T2", "sagittal", 1)], { rows: 1, columns: 3 }, [
        ...ORDER,
      ]),
    ).toEqual({ rows: 1, columns: 3, displaySetInstanceUids: ["ds-1"] });
  });
});

describe("planComparison", () => {
  const prior = STUDY.map((entry) => ({
    ...entry,
    studyInstanceUid: "1.2",
    displaySetInstanceUid: `prior-${entry.seriesNumber}`,
  }));

  it("pairs the first two series of the reader's order row by row, target left", () => {
    expect(planComparison(STUDY, prior, ORDER)).toEqual({
      rows: 2,
      columns: 2,
      displaySetInstanceUids: ["ds-3", "prior-3", "ds-2", "prior-2"],
    });
  });

  it("drops to one row when a study has one series, and to nothing without series", () => {
    expect(planComparison(STUDY, prior.slice(0, 1), ORDER)).toEqual({
      rows: 1,
      columns: 2,
      displaySetInstanceUids: ["ds-3", "prior-5"],
    });
    expect(planComparison(STUDY, [], ORDER)).toBeNull();
  });
});

describe("findSeries", () => {
  it("picks the series of the named plane and weighting by the hanging's rules", () => {
    expect(findSeries(STUDY, { plane: "axial", weighting: "T2" })).toBe(
      STUDY[0],
    );
    expect(findSeries(STUDY, { plane: "sagittal", weighting: "T2" })).toBe(
      STUDY[2],
    );
    expect(findSeries(STUDY, { weighting: "STIR" })).toBe(STUDY[3]);
  });

  it("takes the lowest series number for a plane alone and skips empty series", () => {
    expect(findSeries(STUDY, { plane: "sagittal" })).toBe(STUDY[1]);
    expect(findSeries(STUDY, { plane: "coronal" })).toBeNull();
    expect(findSeries([STUDY[5]], { plane: "sagittal" })).toBeNull();
    expect(findSeries(STUDY, {})).toBeNull();
  });
});
