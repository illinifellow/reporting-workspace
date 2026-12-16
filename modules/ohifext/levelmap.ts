/**
 * The case's level maps as caption data: which disc level an axial key image shows.
 *
 * A level map lists the vertebrae and discs of one series at patient positions (LPS, mm). Nothing
 * is drawn from it; the capture names the level of an axial frame after the nearest disc. Pure.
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

/**
 * Names the disc an axial slice cuts.
 *
 * @param labels - The labels the image is read against.
 * @param slicePoint - A point of the slice (its `ImagePositionPatient`).
 * @param normal - Unit normal of the slice.
 * @param maxDistanceMm - Farthest a disc may lie from the slice.
 * @returns The nearest disc's label (`kind: "level"`), or `undefined` when none is that close.
 */
export const nearestDiscLevel = (
  labels: readonly LevelLabel[],
  slicePoint: Vec3,
  normal: Vec3,
  maxDistanceMm: number,
): string | undefined =>
  labels
    .filter((entry) => entry.kind === "level")
    .map((entry) => ({
      label: entry.label,
      distance: Math.abs(
        entry.position.reduce(
          (sum, value, axis) => sum + (value - slicePoint[axis]) * normal[axis],
          0,
        ),
      ),
    }))
    .filter((entry) => entry.distance <= maxDistanceMm)
    .sort((a, b) => a.distance - b.distance)[0]?.label;

/**
 * The labels an image is read against: its own series' map, else every map of its study (labels
 * are patient positions of the study's frame of reference, so one sagittal map serves the study).
 *
 * @param maps - Level maps by SeriesInstanceUID.
 * @param seriesInstanceUid - The image's series.
 * @param studyInstanceUid - The image's study.
 * @returns The labels; empty when the study has no map.
 */
export const labelsOfImage = (
  maps: Readonly<Record<string, LevelMap>>,
  seriesInstanceUid: string,
  studyInstanceUid: string,
): readonly LevelLabel[] =>
  maps[seriesInstanceUid]?.labels ??
  Object.values(maps)
    .filter((map) => map.studyInstanceUid === studyInstanceUid)
    .flatMap((map) => map.labels);
