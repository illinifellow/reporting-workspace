/**
 * What a captured key image shows (`keyImage/CAPTURED` meta), from the image's DICOM facts, the
 * viewport state and the series' level map (for the disc level of an axial frame). Pure: the adapter
 * gathers the inputs.
 */
import type { KeyImageMeta } from "@/modules/keyimage/types";
import { OHIFEXT_CONFIG } from "@/modules/ohifext/config";
import { nearestLevelLabel, type LevelLabel } from "@/modules/ohifext/levelmap";
import {
  planeNormal,
  planeOf,
  sideOf,
  type Vec3,
} from "@/modules/ohifext/plane";

/** Inputs of {@link buildCaptureMeta}. */
export interface CaptureMetaInput {
  studyUid: string;
  seriesUid: string;
  sopUid: string;
  frame: number;
  /** 0-based index of the image in its stack. */
  imageIndex: number;
  imageCount: number;
  seriesDescription: string;
  studyDate: string;
  /** `ImageOrientationPatient` of the image. */
  orientation: readonly number[] | undefined;
  /** `ImagePositionPatient` of the image. */
  position: Vec3 | undefined;
  /** `ImagePositionPatient` of the stack's first and last images (the stack's middle). */
  stackEnds: readonly [Vec3 | undefined, Vec3 | undefined];
  /** The viewport's VOI range. */
  voiRange: { lower: number; upper: number } | undefined;
  zoom: number;
  priorStudyUids: readonly string[];
  /** Labels the image is read against (`labelsOfImage`); empty without a map. */
  levelLabels: readonly LevelLabel[];
}

/**
 * Builds the meta of a captured frame.
 *
 * @param input - See {@link CaptureMetaInput}.
 * @returns The meta: 1-based `imageIndex`; window centre and width from the VOI range (0 when
 *   unknown); `level` only for an axial image with a disc near it among its labels; `side` only
 *   for a sagittal image whose stack ends are known.
 */
export const buildCaptureMeta = (input: CaptureMetaInput): KeyImageMeta => {
  const plane = planeOf(input.orientation);
  const { midlineToleranceMm, levelMaxDistanceMm } = OHIFEXT_CONFIG.capture;
  const normal = input.orientation ? planeNormal(input.orientation) : null;
  const level =
    plane === "axial" && input.position && normal
      ? nearestLevelLabel(
          input.levelLabels,
          input.position,
          normal,
          levelMaxDistanceMm,
        )
      : undefined;
  const [first, last] = input.stackEnds;
  const side =
    plane === "sagittal" && input.position && first && last
      ? sideOf(input.position[0], (first[0] + last[0]) / 2, midlineToleranceMm)
      : undefined;
  const voi = input.voiRange;
  return {
    studyUid: input.studyUid,
    seriesUid: input.seriesUid,
    sopUid: input.sopUid,
    frame: input.frame,
    imageIndex: input.imageIndex + 1,
    imageCount: input.imageCount,
    plane,
    seriesDescription: input.seriesDescription,
    studyDate: input.studyDate,
    isPrior: input.priorStudyUids.includes(input.studyUid),
    windowCenter: voi ? (voi.upper + voi.lower) / 2 : 0,
    windowWidth: voi ? voi.upper - voi.lower : 0,
    zoom: input.zoom,
    ...(level ? { level } : {}),
    ...(side ? { side } : {}),
  };
};
