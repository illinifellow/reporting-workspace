/**
 * Geometry of key image meta: the plane of an image and the side of a sagittal one.
 *
 * Positions are DICOM patient coordinates in mm (LPS: +x towards the patient's left, +y posterior,
 * +z head). Pure functions; the capture feeds them what Cornerstone reports.
 */
import type { KeyImagePlane } from "@/modules/keyimage/types";

/** A point or direction in patient coordinates. */
export type Vec3 = readonly [number, number, number];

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
