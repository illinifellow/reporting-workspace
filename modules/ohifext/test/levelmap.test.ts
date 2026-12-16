/**
 * Level maps as caption data. Breaks if an axial key image is named after a vertebra, a disc too
 * far from the slice, or the wrong study's map.
 */
import {
  labelsOfImage,
  nearestDiscLevel,
  type LevelLabel,
  type LevelMap,
} from "@/modules/ohifext/levelmap";

const LABELS: LevelLabel[] = [
  { label: "L4", kind: "vertebra", position: [0, 10, 40] },
  { label: "L4-L5", kind: "level", position: [0, 12, 25] },
  { label: "L5", kind: "vertebra", position: [0, 14, 10] },
  { label: "L5-S1", kind: "level", position: [0, 16, -5] },
];

describe("nearestDiscLevel", () => {
  it("names the disc an axial slice cuts, within the distance", () => {
    expect(nearestDiscLevel(LABELS, [0, 0, 27], [0, 0, 1], 12)).toBe("L4-L5");
    expect(nearestDiscLevel(LABELS, [0, 0, -1], [0, 0, 1], 12)).toBe("L5-S1");
    expect(
      nearestDiscLevel(LABELS, [0, 0, 100], [0, 0, 1], 12),
    ).toBeUndefined();
  });
});

describe("labelsOfImage", () => {
  const map: LevelMap = {
    studyInstanceUid: "1.1",
    seriesInstanceUid: "1.1.1",
    labels: LABELS,
  };
  it("reads the series' own map, else its study's, never another study's", () => {
    expect(labelsOfImage({ "1.1.1": map }, "1.1.1", "1.1")).toBe(LABELS);
    expect(labelsOfImage({ "1.1.1": map }, "1.1.2", "1.1")).toEqual(LABELS);
    expect(labelsOfImage({ "1.1.1": map }, "2.2.1", "2.2")).toEqual([]);
  });
});
