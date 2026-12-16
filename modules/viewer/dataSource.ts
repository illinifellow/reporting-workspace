/**
 * The viewer's data source: OHIF's DICOMweb data source on the same-origin static DICOMweb, with a
 * study search the static layout can answer.
 *
 * The server serves `studies/<uid>/series`, series metadata and frames, but no study-level QIDO
 * (`studies?StudyInstanceUID=`). OHIF asks that query before it opens a study and leaves for its
 * "study not found" route on an empty answer, so a study search for one UID is answered from the
 * study's series list; a search without a UID (a study list) answers nothing.
 *
 * Carried by a small OHIF extension of the viewer module, registered after OHIF's default extension.
 */
import {
  OHIF_DICOMWEB_MODULE,
  VIEWER_CONFIG,
  VIEWER_DATA_EXTENSION_ID,
} from "@/modules/viewer/config";

/** A series row as OHIF's DICOMweb data source returns it from `query.series.search`. */
export interface SeriesRow {
  studyInstanceUid: string;
  modality?: string;
  numSeriesInstances?: number;
}

/** A study row in the shape OHIF's DICOMweb `query.studies.search` returns. */
export interface StudyRow {
  studyInstanceUid: string;
  date: string;
  time: string;
  accession: string;
  mrn: string;
  patientName: string;
  description: string;
  modalities: string;
  instances: number;
}

/**
 * Answers a study search from the series of the one study it names.
 *
 * @param params - OHIF search params; only `studyInstanceUid` is read.
 * @param searchSeries - Lists a study's series (OHIF's `query.series.search`).
 * @returns One row for a study with series (modalities joined by `\`, instance counts summed, the
 *   descriptive fields empty); no rows when the study has no series or no UID was given.
 */
export const searchStudyBySeries = async (
  params: { studyInstanceUid?: string } | undefined,
  searchSeries: (studyInstanceUid: string) => Promise<SeriesRow[]>,
): Promise<StudyRow[]> => {
  const studyInstanceUid = params?.studyInstanceUid;
  if (!studyInstanceUid) return [];
  const series = await searchSeries(studyInstanceUid);
  if (!series.length) return [];
  const modalities = [
    ...new Set(series.map((row) => row.modality).filter(Boolean)),
  ];
  return [
    {
      studyInstanceUid,
      date: "",
      time: "",
      accession: "",
      mrn: "",
      patientName: "",
      description: "",
      modalities: modalities.join("\\"),
      instances: series.reduce(
        (sum, row) => sum + (row.numSeriesInstances ?? 0),
        0,
      ),
    },
  ];
};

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
  query: {
    studies: {
      search: (params?: { studyInstanceUid?: string }) => Promise<unknown[]>;
    };
    series: { search: (studyInstanceUid: string) => Promise<SeriesRow[]> };
  };
}

/**
 * Creates the data source (OHIF's `createDataSource` contract).
 *
 * @param configuration - DICOMweb configuration from the app config (`config.ts`).
 * @param servicesManager - OHIF services manager of the viewer instance.
 * @param extensionManager - OHIF extension manager of the viewer instance.
 * @returns OHIF's DICOMweb data source with `query.studies.search` replaced by `searchStudyBySeries`
 *   and `ownsStudy` added: OHIF's metadata store is page-wide, and each viewer instance's route takes
 *   only the studies its own data source loaded (an embedding edit of OHIF's `defaultRouteInit`).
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
  dataSource.query.studies.search = (params) =>
    searchStudyBySeries(params, (uid) => dataSource.query.series.search(uid));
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
