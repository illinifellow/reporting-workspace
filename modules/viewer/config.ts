/**
 * Viewer configuration: the validated module config and the pure builders the component feeds to
 * OHIF (app config, initial route, instance ids).
 *
 * Every viewer on a page is one OHIF instance with an id of its own; OHIF's page-wide Cornerstone
 * registries (rendering engine, tool groups, synchronizers) carry that id, so the id must be unique
 * among the viewers mounted at the same time and safe inside a registry key.
 */
import { z } from "zod";
import { parseConfig } from "@/config";
import { buildViewerCustomizations } from "@/modules/ohifext/customizations";
import rawViewerConfig from "@/modules/viewer/config.yaml";
import { createLogger, serializeError } from "@/modules/logger";

/** Logs image loads the viewer could not complete; OHIF calls it for every failed frame request. */
const viewerLog = createLogger({ module: "viewer" });

/** Validated viewer config (`modules/viewer/config.yaml`). */
export const VIEWER_CONFIG = parseConfig(
  z
    .object({
      scopeClass: z.string().regex(/^[A-Za-z][\w-]*$/),
      ohifRootFontSize: z.number().positive(),
      dicomwebPath: z.string().startsWith("/"),
      dataSourceName: z.string().regex(/^[a-z][a-z0-9-]*$/),
      modeRoute: z.string().regex(/^[a-z][a-z0-9-]*$/),
      maxWebWorkers: z.number().int().min(1).max(16),
      webGlContextCount: z.number().int().min(1).max(8),
      streamingDecode: z.boolean(),
    })
    .strict(),
  rawViewerConfig,
  "modules/viewer/config.yaml",
);

/** Namespace of OHIF's DICOMweb data source module, the base of the viewer's data source. */
export const OHIF_DICOMWEB_MODULE =
  "@ohif/extension-default.dataSourcesModule.dicomweb";

/** Id of the viewer's own OHIF extension that carries the data source (`dataSource.ts`). */
export const VIEWER_DATA_EXTENSION_ID = "reporting-workspace-viewer";

const INSTANCE_ID_PATTERN = /^[A-Za-z0-9_-]{1,64}$/;

/** Instance ids of the viewers mounted right now. */
const liveInstanceIds = new Set<string>();

/**
 * Reserves an instance id while its viewer is mounted.
 *
 * @param instanceId - Letters, digits, `_` and `-`, 1 to 64 characters.
 * @returns Releases the id; call it when the viewer unmounts. Calling it twice is harmless.
 * @throws {Error} When the id has another shape or another mounted viewer holds it.
 */
export const claimInstanceId = (instanceId: string): (() => void) => {
  if (!INSTANCE_ID_PATTERN.test(instanceId))
    throw new Error(
      `Viewer instanceId must match ${INSTANCE_ID_PATTERN}, received ${JSON.stringify(instanceId)}`,
    );
  if (liveInstanceIds.has(instanceId))
    throw new Error(
      `Viewer instanceId "${instanceId}" is already used by a mounted viewer`,
    );
  liveInstanceIds.add(instanceId);
  return () => {
    liveInstanceIds.delete(instanceId);
  };
};

/**
 * Builds the in-memory route OHIF opens first: the viewer mode with the given studies.
 *
 * @param studyUids - StudyInstanceUIDs, target first; at least one.
 * @returns `/<modeRoute>?StudyInstanceUIDs=<uid>,<uid>`.
 * @throws {Error} When the list is empty or a UID is not a dotted-number DICOM UID.
 */
export const buildInitialEntry = (studyUids: readonly string[]): string => {
  if (!studyUids.length)
    throw new Error("Viewer needs at least one StudyInstanceUID");
  const invalid = studyUids.find((uid) => !/^[0-9]+(\.[0-9]+)*$/.test(uid));
  if (invalid !== undefined)
    throw new Error(
      `Viewer received an invalid StudyInstanceUID: ${JSON.stringify(invalid)}`,
    );
  return `/${VIEWER_CONFIG.modeRoute}?StudyInstanceUIDs=${studyUids.join(",")}`;
};

/** Inputs of `buildAppConfig`. */
export interface AppConfigInput {
  /** Page origin, e.g. `https://localhost:3000`; the DICOMweb roots are absolute on it. */
  origin: string;
  /** Logical processors of the machine (`navigator.hardwareConcurrency`); 0 or less counts as 1. */
  hardwareConcurrency: number;
}

/**
 * Builds the OHIF app config of one viewer: the same-origin static DICOMweb data source, no study
 * list, no sign-in routes, no investigational-use dialog, frames decoded only once whole
 * (`streamingDecode`), the decode worker count, the WebGL contexts of its rendering engine and the
 * viewer's customizations (`modules/ohifext/customizations.ts`).
 *
 * @param input - See `AppConfigInput`.
 * @returns The plain config object OHIF's `App` takes as `config`.
 * @throws {Error} When `origin` is not an http(s) origin.
 */
export const buildAppConfig = ({
  origin,
  hardwareConcurrency,
}: AppConfigInput) => {
  if (!/^https?:\/\/[^/]+$/.test(origin))
    throw new Error(
      `Viewer origin must be an http(s) origin, received ${JSON.stringify(origin)}`,
    );
  const root = `${origin}${VIEWER_CONFIG.dicomwebPath}`;
  return {
    routerBasename: "/",
    showStudyList: false,
    // The host pane draws the viewer's sketch while it loads.
    showLoadingIndicator: false,
    // OHIF calls this for every failed image request; without it the failure throws.
    httpErrorHandler: (error: unknown) =>
      viewerLog.warn("image request failed", {
        error: serializeError(error).message,
      }),
    showWarningMessageForCrossOrigin: false,
    showCPUFallbackMessage: false,
    investigationalUseDialog: { option: "never" },
    maxNumberOfWebWorkers: Math.min(
      Math.max(1, Math.floor(hardwareConcurrency / 2)),
      VIEWER_CONFIG.maxWebWorkers,
    ),
    webGlContextCount: VIEWER_CONFIG.webGlContextCount,
    extensions: [],
    modes: [],
    customizationService: buildViewerCustomizations(),
    defaultDataSourceName: VIEWER_CONFIG.dataSourceName,
    dataSources: [
      {
        namespace: `${VIEWER_DATA_EXTENSION_ID}.dataSourcesModule.${VIEWER_CONFIG.dataSourceName}`,
        sourceName: VIEWER_CONFIG.dataSourceName,
        configuration: {
          friendlyName: "Reporting Workspace",
          name: VIEWER_CONFIG.dataSourceName,
          wadoUriRoot: root,
          qidoRoot: root,
          wadoRoot: root,
          staticWado: true,
          qidoSupportsIncludeField: false,
          supportsReject: false,
          supportsFuzzyMatching: false,
          supportsWildcard: false,
          imageRendering: "wadors",
          thumbnailRendering: "wadors",
          enableStudyLazyLoad: true,
          omitQuotationForMultipartRequest: true,
          bulkDataURI: { enabled: false },
          stackRetrieveOptions: {
            retrieveOptions: {
              single: { streaming: VIEWER_CONFIG.streamingDecode },
            },
          },
        },
      },
    ],
  };
};
