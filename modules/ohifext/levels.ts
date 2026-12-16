/**
 * Geometry of level labels and key image meta: which labels a slice shows and where, the plane of
 * an image, the disc level of an axial slice and the side of a sagittal one.
 *
 * Positions are DICOM patient coordinates in mm (LPS: +x towards the patient's left, +y posterior,
 * +z head). Pure functions; the overlay and the capture feed them what Cornerstone reports.
 */
import type { KeyImagePlane } from "@/modules/keyimage/types";

/** A point or direction in patient coordinates. */
export type Vec3 = readonly [number, number, number];

/** One label of a series level map. */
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

const dot = (a: Vec3, b: Vec3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];

const subtract = (a: Vec3, b: Vec3): Vec3 => [
  a[0] - b[0],
  a[1] - b[1],
  a[2] - b[2],
];

/**
 * Unit normal of an image plane.
 *
 * @param orientation - `ImageOrientationPatient`: row direction then column direction (6 numbers).
 * @returns The normalised cross product, or `null` when the input is not 6 finite numbers or the
 *   directions are parallel.
 */
export const planeNormal = (orientation: readonly number[]): Vec3 | null => {
  if (
    orientation.length !== 6 ||
    orientation.some((value) => !Number.isFinite(value))
  )
    return null;
  const [rx, ry, rz, cx, cy, cz] = orientation;
  const normal: Vec3 = [
    ry * cz - rz * cy,
    rz * cx - rx * cz,
    rx * cy - ry * cx,
  ];
  const length = Math.hypot(...normal);
  return length > 1e-6
    ? [normal[0] / length, normal[1] / length, normal[2] / length]
    : null;
};

/** Share of the normal an axis must carry for the plane to be named after it. */
const PLANE_DOMINANCE = 0.8;

/**
 * The anatomical plane of an image.
 *
 * @param orientation - `ImageOrientationPatient` (6 numbers).
 * @returns `sagittal` (normal along x), `coronal` (y), `axial` (z), else `oblique` (also for a
 *   missing or malformed orientation).
 */
export const planeOf = (
  orientation: readonly number[] | undefined,
): KeyImagePlane => {
  const normal = orientation ? planeNormal(orientation) : null;
  if (!normal) return "oblique";
  const [x, y, z] = normal.map(Math.abs);
  if (x >= PLANE_DOMINANCE) return "sagittal";
  if (y >= PLANE_DOMINANCE) return "coronal";
  if (z >= PLANE_DOMINANCE) return "axial";
  return "oblique";
};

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
      distanceMm: Math.abs(dot(subtract(entry.position, planePoint), normal)),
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
 * The disc level an axial slice cuts.
 *
 * @param labels - The series' labels.
 * @param planePoint - A point of the slice (its `ImagePositionPatient`).
 * @param normal - Unit normal of the slice.
 * @param maxDistanceMm - Farthest a level may lie from the slice.
 * @returns The nearest `level` label's text, or `undefined` when none is close enough.
 */
export const nearestLevel = (
  labels: readonly LevelLabel[],
  planePoint: Vec3,
  normal: Vec3,
  maxDistanceMm: number,
): string | undefined => {
  let best: { label: string; distance: number } | undefined;
  for (const entry of labels) {
    if (entry.kind !== "level") continue;
    const distance = Math.abs(
      dot(subtract(entry.position, planePoint), normal),
    );
    if (distance <= maxDistanceMm && (!best || distance < best.distance))
      best = { label: entry.label, distance };
  }
  return best?.label;
};

/**
 * The side of a sagittal slice.
 *
 * @param sliceX - Patient x of the slice (its `ImagePositionPatient[0]`), mm.
 * @param middleX - Patient x of the stack's middle (mean of its first and last slice), mm.
 * @param toleranceMm - Within this distance the slice is `midline`.
 * @returns `left` for a slice on the patient's left (+x in LPS), `right`, or `midline`.
 */
export const sideOf = (
  sliceX: number,
  middleX: number,
  toleranceMm: number,
): "left" | "right" | "midline" => {
  const offset = sliceX - middleX;
  if (Math.abs(offset) <= toleranceMm) return "midline";
  return offset > 0 ? "left" : "right";
};

/**
 * The labels an image is read against: its own series' map, else every map of its study. Labels
 * are patient coordinates of the study's frame of reference, so a map made on one sagittal series
 * holds for the study's other series too.
 *
 * @param maps - Level maps by SeriesInstanceUID.
 * @param seriesInstanceUid - The image's series.
 * @param studyInstanceUid - The image's study.
 * @returns The labels; empty when the study has no map.
 */
export const labelsForImage = (
  maps: Readonly<Record<string, LevelMap>>,
  seriesInstanceUid: string,
  studyInstanceUid: string,
): readonly LevelLabel[] =>
  maps[seriesInstanceUid]?.labels ??
  Object.values(maps)
    .filter((map) => map.studyInstanceUid === studyInstanceUid)
    .flatMap((map) => map.labels);
