/**
 * The case's level maps: the level labels a slice shows and where, and the disc level an axial key
 * image is named after.
 *
 * A level map lists the vertebrae and discs of one series at patient positions (LPS, mm). The
 * viewer draws the labels near the slice on screen (`levelOverlay.ts`); the capture names the level
 * of an axial frame after the nearest label. Pure.
 */
import type { Vec3 } from "@/modules/ohifext/plane";

/** One vertebra or disc of a level map. */
export interface LevelLabel {
  label: string;
  kind: "vertebra" | "level";
  position: Vec3;
}

/** The level map of one series. */
export interface LevelMap {
  studyInstanceUid: string;
  seriesInstanceUid: string;
  labels: readonly LevelLabel[];
}

/** A label placed on screen. */
export interface PlacedLabel {
  label: string;
  kind: LevelLabel["kind"];
  /** Canvas position, CSS px. */
  x: number;
  y: number;
  /** Distance of the label from the slice plane, mm. */
  distanceMm: number;
}

/**
 * Distance of a point from a plane.
 *
 * @param point - The point.
 * @param planePoint - A point of the plane.
 * @param normal - Unit normal of the plane.
 * @returns The distance, mm.
 */
const planeDistance = (point: Vec3, planePoint: Vec3, normal: Vec3) =>
  Math.abs(
    point.reduce(
      (sum, value, axis) => sum + (value - planePoint[axis]) * normal[axis],
      0,
    ),
  );

/** Inputs of {@link placeLevelLabels}. */
export interface PlaceLabelsInput {
  labels: readonly LevelLabel[];
  /** A point of the slice plane (the camera's focal point). */
  planePoint: Vec3;
  /** Unit normal of the slice plane. */
  normal: Vec3;
  /** Projects a patient point to canvas CSS px (Cornerstone's `worldToCanvas`). */
  toCanvas: (point: Vec3) => readonly [number, number];
  /** Labels farther from the plane are left out, mm. */
  maxDistanceMm: number;
  /** Labels closer than this on screen keep only the one nearest the plane, px. */
  mergeDistancePx: number;
}

/**
 * Places the labels a slice shows.
 *
 * @param input - See {@link PlaceLabelsInput}.
 * @returns Labels within the distance, nearest the plane first, with no two closer on screen than
 *   the merge distance (an axial slice between two levels shows the nearer one).
 */
export const placeLevelLabels = ({
  labels,
  planePoint,
  normal,
  toCanvas,
  maxDistanceMm,
  mergeDistancePx,
}: PlaceLabelsInput): PlacedLabel[] => {
  const candidates = labels
    .map((entry) => ({
      entry,
      distanceMm: planeDistance(entry.position, planePoint, normal),
    }))
    .filter(({ distanceMm }) => distanceMm <= maxDistanceMm)
    .sort((a, b) => a.distanceMm - b.distanceMm);
  const placed: PlacedLabel[] = [];
  for (const { entry, distanceMm } of candidates) {
    const [x, y] = toCanvas(entry.position);
    if (!Number.isFinite(x) || !Number.isFinite(y)) continue;
    if (
      placed.some(
        (other) => Math.hypot(other.x - x, other.y - y) < mergeDistancePx,
      )
    )
      continue;
    placed.push({ label: entry.label, kind: entry.kind, x, y, distanceMm });
  }
  return placed;
};

/**
 * Names the level an axial slice shows: the label nearest the slice, vertebra or disc alike, so the
 * caption names what the viewer's own overlay draws on that image.
 *
 * @param labels - The labels the image is read against.
 * @param slicePoint - A point of the slice (its `ImagePositionPatient`).
 * @param normal - Unit normal of the slice.
 * @param maxDistanceMm - Farthest a label may lie from the slice.
 * @returns The nearest label, or `undefined` when none is that close.
 */
export const nearestLevelLabel = (
  labels: readonly LevelLabel[],
  slicePoint: Vec3,
  normal: Vec3,
  maxDistanceMm: number,
): string | undefined =>
  labels
    .map((entry) => ({
      label: entry.label,
      distance: planeDistance(entry.position, slicePoint, normal),
    }))
    .filter((entry) => entry.distance <= maxDistanceMm)
    .sort((a, b) => a.distance - b.distance)[0]?.label;

/**
 * Whether a map's labels all lie on one line: the map of an axial stack, whose labels are the
 * centres of the slices naming each level. Such a label says only how high a level is; its point is
 * the middle of the axial field of view (in front of the spine), not a vertebra or a disc. Labels of
 * sagittal slices sit on the vertebrae and discs, which bend away from any line by centimetres.
 *
 * @param labels - The map's labels.
 * @param toleranceMm - Farthest a label may lie from the line through the two labels farthest
 *   apart and still count as on it.
 * @returns True for fewer than three labels (no bend to see) or when every label is on the line.
 */
export const isSliceCentreLine = (
  labels: readonly LevelLabel[],
  toleranceMm: number,
): boolean => {
  if (labels.length < 3) return true;
  const points = labels.map((entry) => entry.position);
  let ends: [Vec3, Vec3] = [points[0], points[1]];
  let span = 0;
  points.forEach((first, index) =>
    points.slice(index + 1).forEach((second) => {
      const length = Math.hypot(
        ...first.map((value, axis) => value - second[axis]),
      );
      if (length > span) {
        span = length;
        ends = [first, second];
      }
    }),
  );
  if (span === 0) return true;
  const [start, end] = ends;
  const direction = start.map((value, axis) => (end[axis] - value) / span);
  return points.every((point) => {
    const offset = point.map((value, axis) => value - start[axis]);
    const along = offset.reduce(
      (sum, value, axis) => sum + value * direction[axis],
      0,
    );
    return (
      Math.hypot(
        ...offset.map((value, axis) => value - along * direction[axis]),
      ) <= toleranceMm
    );
  });
};

/**
 * The labels an image is read against: its own series' map, else ONE map of its study whose labels
 * sit on the anatomy (labels are patient positions of the study's frame of reference, so one
 * sagittal map serves the study). A map of axial slice centres ({@link isSliceCentreLine}) serves
 * only its own series: drawn on another series it would put every label in front of the spine and
 * stop where the axial stack stops. Maps of different series of one study place the same levels a
 * little apart, so their union would draw every label twice; the study's map with the most labels
 * is read, the lowest series UID breaking a tie, so every image of the study reads the same one.
 *
 * @param maps - Level maps by SeriesInstanceUID.
 * @param seriesInstanceUid - The image's series.
 * @param studyInstanceUid - The image's study.
 * @param lineToleranceMm - Tolerance of {@link isSliceCentreLine}, mm.
 * @returns The labels; empty when the study has no map that sits on the anatomy.
 */
export const labelsOfImage = (
  maps: Readonly<Record<string, LevelMap>>,
  seriesInstanceUid: string,
  studyInstanceUid: string,
  lineToleranceMm: number,
): readonly LevelLabel[] =>
  maps[seriesInstanceUid]?.labels ??
  Object.values(maps)
    .filter(
      (map) =>
        map.studyInstanceUid === studyInstanceUid &&
        !isSliceCentreLine(map.labels, lineToleranceMm),
    )
    .sort(
      (a, b) =>
        b.labels.length - a.labels.length ||
        a.seriesInstanceUid.localeCompare(b.seriesInstanceUid),
    )[0]?.labels ??
  [];

/** A box on the canvas, CSS px. */
export interface CanvasBox {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

/**
 * Leaves out the labels whose box would cover text already on the image (the viewport's corner
 * text).
 *
 * @param placed - Placed labels.
 * @param boxOf - The box a label draws (marker and text).
 * @param taken - Boxes of the text on the image.
 * @returns The labels clear of every taken box, in their order.
 */
export const clearOfText = (
  placed: readonly PlacedLabel[],
  boxOf: (label: PlacedLabel) => CanvasBox,
  taken: readonly CanvasBox[],
): PlacedLabel[] =>
  placed.filter((label) => {
    const box = boxOf(label);
    return !taken.some(
      (area) =>
        box.left < area.right &&
        box.right > area.left &&
        box.top < area.bottom &&
        box.bottom > area.top,
    );
  });
