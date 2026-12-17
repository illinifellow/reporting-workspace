/**
 * Level maps: the labels a slice shows and the disc an axial key image is named after. Breaks if
 * labels far from the slice leak in, two axial levels stack on one spot, an axial key image is named
 * after a vertebra or a disc too far from the slice, or the wrong study's map is read.
 */
import {
  clearOfText,
  labelsOfImage,
  nearestLevelLabel,
  placeLevelLabels,
  type LevelLabel,
  type LevelMap,
} from "@/modules/ohifext/levelmap";

const LABELS: LevelLabel[] = [
  { label: "L4", kind: "vertebra", position: [0, 10, 40] },
  { label: "L4-L5", kind: "level", position: [0, 12, 25] },
  { label: "L5", kind: "vertebra", position: [0, 14, 10] },
  { label: "L5-S1", kind: "level", position: [0, 16, -5] },
];

describe("placeLevelLabels", () => {
  const project = (point: readonly number[]) =>
    [point[1] * 10, -point[2] * 10] as const;

  it("shows every label of a sagittal slice near the midline, nearest first", () => {
    const placed = placeLevelLabels({
      labels: LABELS,
      planePoint: [3, 0, 0],
      normal: [1, 0, 0],
      toCanvas: project,
      maxDistanceMm: 40,
      mergeDistancePx: 14,
    });
    expect(placed.map((label) => label.label).sort()).toEqual([
      "L4",
      "L4-L5",
      "L5",
      "L5-S1",
    ]);
    expect(placed.every((label) => label.distanceMm === 3)).toBe(true);
  });

  it("leaves out labels beyond the distance", () => {
    expect(
      placeLevelLabels({
        labels: LABELS,
        planePoint: [60, 0, 0],
        normal: [1, 0, 0],
        toCanvas: project,
        maxDistanceMm: 40,
        mergeDistancePx: 14,
      }),
    ).toEqual([]);
  });

  it("keeps one label where several project onto one spot (an axial slice)", () => {
    const placed = placeLevelLabels({
      labels: LABELS,
      planePoint: [0, 0, 22],
      normal: [0, 0, 1],
      toCanvas: () => [100, 100],
      maxDistanceMm: 40,
      mergeDistancePx: 14,
    });
    expect(placed).toEqual([
      { label: "L4-L5", kind: "level", x: 100, y: 100, distanceMm: 3 },
    ]);
  });
});

describe("nearestLevelLabel", () => {
  it("names the label nearest an axial slice, vertebra or disc, within the distance", () => {
    expect(nearestLevelLabel(LABELS, [0, 0, 12], [0, 0, 1], 12)).toBe("L5");
    expect(nearestLevelLabel(LABELS, [0, 0, 27], [0, 0, 1], 12)).toBe("L4-L5");
    expect(nearestLevelLabel(LABELS, [0, 0, -1], [0, 0, 1], 12)).toBe("L5-S1");
    expect(
      nearestLevelLabel(LABELS, [0, 0, 100], [0, 0, 1], 12),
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

  // Two sagittal maps of one study place the same levels a little apart; read together they drew
  // every label twice on a series without a map of its own.
  it("reads one map of the study for a series without its own, never their union", () => {
    const shifted: LevelMap = {
      studyInstanceUid: "1.1",
      seriesInstanceUid: "1.1.0",
      labels: LABELS.slice(0, 3).map((entry) => ({
        ...entry,
        position: [entry.position[0] + 1, entry.position[1], entry.position[2]],
      })),
    };
    const maps = { "1.1.0": shifted, "1.1.1": map };
    expect(labelsOfImage(maps, "1.1.9", "1.1")).toBe(LABELS);
    expect(
      labelsOfImage(
        { ...maps, "1.1.2": { ...map, seriesInstanceUid: "1.1.2" } },
        "1.1.9",
        "1.1",
      ),
    ).toBe(LABELS);
  });
});

describe("clearOfText", () => {
  const label = (name: string, x: number, y: number) => ({
    label: name,
    kind: "level" as const,
    x,
    y,
    distanceMm: 0,
  });
  const boxOf = ({ x, y }: { x: number; y: number }) => ({
    left: x,
    top: y - 5,
    right: x + 30,
    bottom: y + 5,
  });

  // A label drawn over the viewport's corner text made both unreadable.
  it("leaves out the labels that would cover corner text and keeps the rest", () => {
    const corner = { left: 0, top: 0, right: 120, bottom: 80 };
    expect(
      clearOfText(
        [label("T11", 100, 40), label("L1", 200, 40), label("L2", 100, 120)],
        boxOf,
        [corner],
      ).map((entry) => entry.label),
    ).toEqual(["L1", "L2"]);
  });
});
