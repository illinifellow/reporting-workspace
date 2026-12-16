/**
 * Study search of the viewer's data source: OHIF checks a study exists before opening it and leaves
 * for "study not found" on an empty answer. Breaks if a study with series were reported missing (the
 * viewer would never open it) or a study list query hit the server, which has no study index.
 */
import { searchStudyBySeries } from "@/modules/viewer/dataSource";

describe("searchStudyBySeries", () => {
  it("answers one row built from the study's series", async () => {
    const rows = await searchStudyBySeries(
      { studyInstanceUid: "1.2" },
      async () => [
        { studyInstanceUid: "1.2", modality: "MR", numSeriesInstances: 11 },
        { studyInstanceUid: "1.2", modality: "MR", numSeriesInstances: 10 },
        { studyInstanceUid: "1.2", modality: "SR" },
      ],
    );
    expect(rows).toEqual([
      expect.objectContaining({
        studyInstanceUid: "1.2",
        modalities: "MR\\SR",
        instances: 21,
      }),
    ]);
  });

  it("answers nothing without a UID or without series", async () => {
    const searchSeries = jest.fn(async () => []);
    expect(await searchStudyBySeries(undefined, searchSeries)).toEqual([]);
    expect(searchSeries).not.toHaveBeenCalled();
    expect(
      await searchStudyBySeries({ studyInstanceUid: "9" }, searchSeries),
    ).toEqual([]);
  });
});
