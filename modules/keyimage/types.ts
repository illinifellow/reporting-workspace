/**
 * The key-image contract between the viewer and the report.
 *
 * The report asks for a frame (`keyImage/CAPTURE_REQUESTED`, from the viewer's "Add key image", its
 * shortcut, or a frame dropped on the editor); the OHIF extension renders the active (or named)
 * viewport without the level overlay and answers with `keyImage/CAPTURED` (the WebP object URL, its
 * natural size and what the frame shows) or `keyImage/CAPTURE_FAILED`. The report inserts the image
 * where the request said and uploads it.
 */

/** Where a captured frame goes: the remembered caret, or a document position from a drop. */
export type KeyImageTarget = { kind: "caret" } | { kind: "drop"; pos: number };

/** A viewport of one viewer instance (a frame dragged from a viewport names its source). */
export interface KeyImageViewportRef {
  instanceId: string;
  viewportId: string;
}

/** Plane of a captured frame, from `ImageOrientationPatient`. */
export type KeyImagePlane = "sagittal" | "axial" | "coronal" | "oblique";

/** The captured pixels: an object URL of a WebP at its natural size. */
export interface KeyImagePixels {
  blobUrl: string;
  mime: "image/webp";
  width: number;
  height: number;
}

/** What a captured frame shows, for the caption and the `key_images` row. */
export interface KeyImageMeta {
  studyUid: string;
  seriesUid: string;
  sopUid: string;
  frame: number;
  /** 1-based position of the image in its series. */
  imageIndex: number;
  imageCount: number;
  plane: KeyImagePlane;
  seriesDescription: string;
  /** DICOM `StudyDate`, `YYYYMMDD`, or an ISO date. */
  studyDate: string;
  isPrior: boolean;
  windowCenter: number;
  windowWidth: number;
  zoom: number;
  /** Vertebral level from the series level map (`L4-L5`), when the series has one. */
  level?: string;
  /** Side from the DICOM geometry, when known. */
  side?: "left" | "right" | "midline";
}

/** Payload of `keyImage/CAPTURE_REQUESTED`. */
export interface CaptureRequestedPayload {
  requestId: string;
  target: KeyImageTarget;
  /** The viewport to capture; absent means the active viewport of the last focused viewer. */
  viewport?: KeyImageViewportRef;
}

/** Payload of `keyImage/CAPTURED`. */
export interface CapturedPayload {
  requestId: string;
  target: KeyImageTarget;
  image: KeyImagePixels;
  meta: KeyImageMeta;
}

/** Payload of `keyImage/CAPTURE_FAILED`. */
export interface CaptureFailedPayload {
  requestId: string;
  /** Machine code (`NO_VIEWPORT`, `NO_IMAGE`, `ENCODE_FAILED`, …). */
  code: string;
  /** What went wrong, for logs. */
  debug: string;
}

/** MIME type of a frame dragged from a viewport; its data is a JSON {@link KeyImageViewportRef}. */
export const KEY_IMAGE_DRAG_MIME = "application/x-reporting-workspace-frame";
