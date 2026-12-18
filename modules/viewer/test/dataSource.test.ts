/**
 * The viewer's data source wrapper around OHIF's DICOMweb data source. Breaks if a failed study
 * search escapes as a rejection again: OHIF's study panel awaits it without a catch, so a dropped
 * network or refused DICOMweb would surface as an unhandled error over the workspace.
 */
import { OHIF_DICOMWEB_MODULE } from "@/modules/viewer/config";
import { viewerDataExtension } from "@/modules/viewer/dataSource";

/**
 * Builds the wrapped data source over a stand-in whose study search answers `search`.
 *
 * @param search - The stand-in's study search.
 * @returns The data source the viewer would use.
 */
const dataSourceWith = (search: (params: unknown) => Promise<unknown[]>) => {
  const [{ createDataSource }] = viewerDataExtension.getDataSourcesModule();
  return createDataSource(
    {},
    {},
    {
      getModuleEntry: (id: string) =>
        id === OHIF_DICOMWEB_MODULE
          ? {
              createDataSource: () => ({
                initialize: () => undefined,
                retrieve: {
                  series: { metadata: async () => [] },
                  getWadoDicomWebClient: () => ({
                    setVerbose: () => undefined,
                  }),
                },
                query: { studies: { search } },
              }),
            }
          : undefined,
    },
  );
};

describe("viewer data source", () => {
  it("answers no studies when the study search request fails", async () => {
    const dataSource = dataSourceWith(() =>
      Promise.reject(new Error("request failed")),
    );
    await expect(
      dataSource.query.studies.search({ studyInstanceUid: "1.2.3" }),
    ).resolves.toEqual([]);
  });

  it("passes a successful study search through unchanged", async () => {
    const studies = [{ StudyInstanceUID: "1.2.3" }];
    const dataSource = dataSourceWith(async () => studies);
    await expect(
      dataSource.query.studies.search({ studyInstanceUid: "1.2.3" }),
    ).resolves.toBe(studies);
  });
});
