/**
 * The parts of Cornerstone viewports the extension reads, typed as the extension uses them, and
 * the metadata lookups of one image.
 *
 * OHIF side only: imported by the adapter, the overlay and the capture, never by the platform.
 */
import { metaData } from "@cornerstonejs/core";
import type { Vec3 } from "@/modules/ohifext/levels";

/** Cornerstone's camera. */
export interface CameraLike {
  focalPoint?: Vec3;
  viewPlaneNormal?: Vec3;
}

/** The members of a Cornerstone stack viewport the extension calls. */
export interface StackViewportLike {
  id: string;
  type?: string;
  element: HTMLDivElement;
  getCanvas: () => HTMLCanvasElement;
  getCamera: () => CameraLike;
  worldToCanvas: (point: Vec3) => [number, number];
  getImageIds?: () => string[];
  getCurrentImageIdIndex?: () => number;
  getCurrentImageId?: () => string | undefined;
  getProperties?: () => {
    voiRange?: { lower: number; upper: number };
    [key: string]: unknown;
  };
  setProperties?: (properties: unknown) => void;
  getViewPresentation?: () => {
    rotation?: number;
    flipHorizontal?: boolean;
    flipVertical?: boolean;
  };
  setViewPresentation?: (presentation: unknown) => void;
  getZoom?: () => number;
  getImageData?: () => { dimensions?: number[] } | undefined;
  setStack?: (imageIds: string[], index?: number) => Promise<unknown>;
  resetCamera?: () => void;
  render: () => void;
  getRenderingEngine: () => RenderingEngineLike | undefined;
}

/** The members of a rendering engine the capture calls. */
export interface RenderingEngineLike {
  id: string;
  enableElement: (input: {
    viewportId: string;
    type: string;
    element: HTMLDivElement;
    defaultOptions?: unknown;
  }) => void;
  disableElement: (viewportId: string) => void;
  getViewport: (viewportId: string) => StackViewportLike | undefined;
}

/** What one image's DICOM metadata says, as far as the extension needs it. */
export interface ImageFacts {
  studyInstanceUid: string;
  seriesInstanceUid: string;
  sopInstanceUid: string;
  seriesDescription: string;
  /** `YYYYMMDD`, `""` when absent. */
  studyDate: string;
  orientation: number[] | undefined;
  position: Vec3 | undefined;
  /** 1-based frame of a multi-frame instance, 1 otherwise. */
  frame: number;
}

const asString = (value: unknown): string =>
  typeof value === "string" ? value : "";

/**
 * Reads the facts of one image from Cornerstone's metadata providers.
 *
 * @param imageId - Cornerstone image id.
 * @returns The facts; empty strings and `undefined` where the metadata has nothing.
 */
export const readImageFacts = (imageId: string): ImageFacts => {
  const series = (metaData.get("generalSeriesModule", imageId) ?? {}) as Record<
    string,
    unknown
  >;
  const study = (metaData.get("generalStudyModule", imageId) ?? {}) as Record<
    string,
    unknown
  >;
  const common = (metaData.get("sopCommonModule", imageId) ?? {}) as Record<
    string,
    unknown
  >;
  const plane = (metaData.get("imagePlaneModule", imageId) ?? {}) as Record<
    string,
    unknown
  >;
  const frameMatch = /\/frames\/(\d+)/.exec(imageId);
  const position = plane.imagePositionPatient as number[] | undefined;
  return {
    studyInstanceUid: asString(
      series.studyInstanceUID ?? study.studyInstanceUID,
    ),
    seriesInstanceUid: asString(series.seriesInstanceUID),
    sopInstanceUid: asString(common.sopInstanceUID),
    seriesDescription: asString(series.seriesDescription),
    studyDate: asString(study.studyDate),
    orientation: plane.imageOrientationPatient as number[] | undefined,
    position:
      position?.length === 3
        ? [position[0], position[1], position[2]]
        : undefined,
    frame: frameMatch ? Number(frameMatch[1]) : 1,
  };
};
