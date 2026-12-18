/**
 * The seam between the OHIF side of the extension and the platform side.
 *
 * Each running OHIF instance is wrapped in a {@link ViewerInstanceHandle} built by the extension's
 * adapter (`adapter.ts`, the only code that touches OHIF and Cornerstone) and listed in the
 * instance registry (`instances.ts`). The `viewer` sagas see OHIF only through these plain types,
 * so the store, the sagas and every other module stay free of OHIF imports.
 */
import type { LevelMap } from "@/modules/ohifext/levelmap";
import type { KeyImageMeta } from "@/modules/keyimage/types";

/** A series a viewer loaded, as the platform needs it. */
export interface ViewerSeries {
  studyInstanceUid: string;
  seriesInstanceUid: string;
  /** OHIF display set id (what a viewport shows). */
  displaySetInstanceUid: string;
  /** DICOM `SeriesDescription`, `""` when absent. */
  description: string;
  /** DICOM `SeriesNumber`, `0` when absent. */
  seriesNumber: number;
  modality: string;
  /** Images in the series. */
  imageCount: number;
  /** Plane from the first image's `ImageOrientationPatient`. */
  plane: KeyImageMeta["plane"];
}

/** What a viewer instance reports. */
export type ViewerEvent =
  | { kind: "seriesLoaded"; series: ViewerSeries[] }
  | { kind: "viewportActivated"; viewportId: string }
  | {
      kind: "imageChanged";
      viewportId: string;
      seriesInstanceUid: string;
      /** 0-based index of the shown image in its series. */
      imageIndex: number;
      imageCount: number;
    }
  | { kind: "error"; code: string; debug: string }
  /** The first image of the reader's hanging is on screen (once per hanging). */
  | { kind: "painted" }
  /** The reader pressed "Add key image" over a viewport. */
  | { kind: "keyImageRequested"; viewportId: string }
  /** The reader pressed the compare toggle of OHIF's toolbar. */
  | { kind: "compareRequested" }
  /**
   * OHIF ran its own hanging protocol over the grid (once the studies' first series settle),
   * replacing the reader's hanging; the bridge lays the reader's hanging again.
   */
  | { kind: "protocolApplied" };

/** Discrete viewer actions the platform's `viewer.*` commands run. */
export type ViewerAction =
  | { kind: "tool"; tool: ViewerTool }
  | { kind: "reset" }
  | { kind: "slice"; step: 1 | -1 }
  | { kind: "series"; step: 1 | -1 }
  | {
      kind: "layoutNext";
      /** The grids to cycle through (the bridge fills them from the settings' layouts). */
      grids?: readonly { rows: number; columns: number }[];
    }
  | { kind: "maximize" }
  /** Shows the 0-based image of the active viewport's series. */
  | { kind: "goToSlice"; imageIndex: number }
  /** Puts a display set into the active viewport. */
  | { kind: "showSeries"; displaySetInstanceUid: string }
  /** Sets the grid to rows × columns. */
  | { kind: "layout"; rows: number; columns: number }
  /** Sets the active viewport's window width and centre. */
  | { kind: "windowLevel"; window: number; level: number };

/** Mouse tools the toolbar switches between (primary button). */
export type ViewerTool =
  "stackScroll" | "windowLevel" | "zoom" | "pan" | "length" | "angle";

/** What a hanging plan puts into the grid: one display set per viewport, row by row. */
export interface HangingPlan {
  rows: number;
  columns: number;
  displaySetInstanceUids: string[];
}

/** A captured frame: the WebP pixels and what the frame shows. */
export interface CapturedFrame {
  blob: Blob;
  width: number;
  height: number;
  meta: KeyImageMeta;
}

/** One running OHIF instance, as the platform drives it. */
export interface ViewerInstanceHandle {
  instanceId: string;
  /**
   * Starts reporting the instance's events.
   *
   * @param emit - Receives every event, synchronously, as OHIF raises it.
   * @returns Stops reporting.
   */
  listen: (emit: (event: ViewerEvent) => void) => () => void;
  /**
   * Runs a discrete action on the instance's active viewport.
   *
   * @param action - The action.
   * @throws {Error} When OHIF rejects the command (the saga reports it).
   */
  run: (action: ViewerAction) => void;
  /**
   * Closes or opens the series panel (OHIF's left panel) and the measurement panel (its right
   * one) to their strips, so a narrow viewer keeps its images instead of panels at their fixed
   * widths.
   *
   * @param closed - Whether each panel is closed: `series` the left one, `measurement` the right;
   *   a panel left out keeps its state.
   */
  setPanelsClosed: (closed: {
    series?: boolean;
    measurement?: boolean;
  }) => void;
  /**
   * Fills the grid as a hanging plan says.
   *
   * @param plan - Layout and display sets.
   */
  hang: (plan: HangingPlan) => void;
  /**
   * Shows the compare toggle as the platform decides: absent without a prior to compare with, lit
   * while the prior hangs beside the target.
   *
   * @param state - Whether the toggle is offered and whether it is on.
   */
  showComparison: (state: { available: boolean; active: boolean }) => void;
  /**
   * Gives the instance the level maps of its studies and whether their labels are drawn.
   *
   * @param maps - Level maps by SeriesInstanceUID.
   * @param visible - Whether the level labels are drawn.
   */
  setLevels: (
    maps: Readonly<Record<string, LevelMap>>,
    visible: boolean,
  ) => void;
  /**
   * Makes the "Add key image" button over every viewport available or not.
   *
   * @param reason - Why the command cannot run now, in the reader's words (the button's hint);
   *   `null` when it can.
   */
  setKeyImageBlocked: (reason: string | null) => void;
  /**
   * Renders a viewport's current image at its natural size, with the window and the reader's
   * measurements, without the level labels, corner text or cursor.
   *
   * @param viewportId - The viewport; absent means the active one.
   * @param context - Which studies are priors, and the level maps that name a frame's disc.
   * @returns The frame.
   * @throws {CaptureError} With a machine code when nothing can be captured.
   */
  capture: (
    viewportId: string | undefined,
    context: CaptureContext,
  ) => Promise<CapturedFrame>;
}

/** What a capture needs from the platform. */
export interface CaptureContext {
  /** StudyInstanceUIDs of the case's priors. */
  priorStudyUids: readonly string[];
  /** Level maps by SeriesInstanceUID (caption data only). */
  levelMaps: Readonly<Record<string, LevelMap>>;
}

/** A capture that could not be made; `code` goes into `keyImage/CAPTURE_FAILED`. */
export class CaptureError extends Error {
  override name = "CaptureError";

  /**
   * @param code - Machine code: `NO_VIEWER`, `NO_VIEWPORT`, `NO_IMAGE`, `RENDER_FAILED`,
   *   `ENCODE_FAILED`.
   * @param message - What went wrong, for logs.
   */
  constructor(
    readonly code: string,
    message: string,
  ) {
    super(message);
  }
}
