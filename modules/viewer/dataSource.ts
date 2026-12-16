/**
 * The viewer's data source: OHIF's DICOMweb data source on the same-origin DICOMweb (the server
 * answers the study search and serves series lists, metadata and frames), told which studies it
 * loaded, since OHIF's metadata store is page-wide and several viewers share the page.
 *
 * Carried by a small OHIF extension of the viewer module, registered after OHIF's default extension.
 */
import {
  OHIF_DICOMWEB_MODULE,
  VIEWER_CONFIG,
  VIEWER_DATA_EXTENSION_ID,
} from "@/modules/viewer/config";

/** The part of OHIF's extension manager the data source uses. */
interface ExtensionManagerLike {
  getModuleEntry: (id: string) =>
    | {
        createDataSource: (
          configuration: unknown,
          servicesManager: unknown,
          extensionManager: unknown,
        ) => DataSourceLike;
      }
    | undefined;
}

/** The part of an OHIF DICOMweb data source the wrapper touches. */
interface DataSourceLike {
  retrieve: {
    series: {
      metadata: (options: { StudyInstanceUID: string }) => Promise<unknown>;
    };
  };
  /** Added here: true for a study this data source loaded (see `createDataSource`). */
  ownsStudy?: (studyInstanceUid: string) => boolean;
}

/**
 * Creates the data source (OHIF's `createDataSource` contract).
 *
 * @param configuration - DICOMweb configuration from the app config (`config.ts`).
 * @param servicesManager - OHIF services manager of the viewer instance.
 * @param extensionManager - OHIF extension manager of the viewer instance.
 * @returns OHIF's DICOMweb data source with `ownsStudy` added: OHIF's metadata store is page-wide,
 *   and each viewer instance's route takes only the studies its own data source loaded (an embedding
 *   edit of OHIF's `defaultRouteInit`).
 * @throws {Error} When OHIF's default extension (the DICOMweb module) is not registered.
 */
const createDataSource = (
  configuration: unknown,
  servicesManager: unknown,
  extensionManager: ExtensionManagerLike,
): DataSourceLike => {
  const dicomweb = extensionManager.getModuleEntry(OHIF_DICOMWEB_MODULE);
  if (!dicomweb)
    throw new Error(
      `Viewer data source needs ${OHIF_DICOMWEB_MODULE}; register OHIF's default extension first`,
    );
  const dataSource = dicomweb.createDataSource(
    configuration,
    servicesManager,
    extensionManager,
  );
  const loadedStudies = new Set<string>();
  const retrieveSeriesMetadata = dataSource.retrieve.series.metadata;
  dataSource.retrieve.series.metadata = (options) => {
    loadedStudies.add(options.StudyInstanceUID);
    return retrieveSeriesMetadata(options);
  };
  dataSource.ownsStudy = (studyInstanceUid) =>
    loadedStudies.has(studyInstanceUid);
  return dataSource;
};

/** OHIF extension that registers the viewer's data source module. */
export const viewerDataExtension = {
  id: VIEWER_DATA_EXTENSION_ID,
  getDataSourcesModule: () => [
    {
      name: VIEWER_CONFIG.dataSourceName,
      type: "webApi",
      createDataSource,
    },
  ],
};
