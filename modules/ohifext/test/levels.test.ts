/**
 * Level label geometry: which labels a slice shows and where, the plane of an image, the level of
 * an axial key image and the side of a sagittal one. Breaks if labels far from the slice leak in, two
 * axial levels stack on one spot, a sagittal slice is called axial, or left and right swap (LPS: +x
 * is the patient's left).
 */
import {
  nearestLevel,
  placeLevelLabels,
  planeOf,
  sideOf,
  type LevelLabel,
} from "@/modules/ohifext/levels";

const SAGITTAL = [0, 1, 0, 0, 0, -1];
const AXIAL = [1, 0, 0, 0, 1, 0];

const LABELS: LevelLabel[] = [
  { label: "L4", kind: "vertebra", position: [0, 10, 40] },
  { label: "L4-L5", kind: "level", position: [0, 12, 25] },
  { label: "L5", kind: "vertebra", position: [0, 14, 10] },
  { label: "L5-S1", kind: "level", position: [0, 16, -5] },
];

describe("planeOf", () => {
  it("names the plane by the image normal", () => {
    expect(planeOf(SAGITTAL)).toBe("sagittal");
    expect(planeOf(AXIAL)).toBe("axial");
    expect(planeOf([1, 0, 0, 0, 0, -1])).toBe("coronal");
    expect(planeOf([1, 0, 0, 0, 0.7, 0.7])).toBe("oblique");
    expect(planeOf(undefined)).toBe("oblique");
  });
});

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

describe("nearestLevel", () => {
  it("names the disc level an axial slice cuts, within the distance", () => {
    expect(nearestLevel(LABELS, [0, 0, 27], [0, 0, 1], 12)).toBe("L4-L5");
    expect(nearestLevel(LABELS, [0, 0, -1], [0, 0, 1], 12)).toBe("L5-S1");
    expect(nearestLevel(LABELS, [0, 0, 100], [0, 0, 1], 12)).toBeUndefined();
  });
});

describe("sideOf", () => {
  it("reads +x as the patient's left and a band around the middle as midline", () => {
    expect(sideOf(12, 0, 4)).toBe("left");
    expect(sideOf(-12, 0, 4)).toBe("right");
    expect(sideOf(3, 0, 4)).toBe("midline");
  });
});
