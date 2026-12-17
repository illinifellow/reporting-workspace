/**
 * Viewer config builders: the route OHIF opens, the same-origin DICOMweb data source and the
 * per-instance id reservation. Breaks if two viewers could share one id (their Cornerstone tool
 * groups and rendering engines would collide), if a bad UID reached OHIF's route, or if the data
 * source pointed anywhere but the session-guarded `/dicom-web` of this origin.
 */
import {
  buildAppConfig,
  buildInitialEntry,
  claimInstanceId,
  VIEWER_CONFIG,
} from "@/modules/viewer/config";

describe("claimInstanceId", () => {
  it("reserves an id while mounted and frees it on release", () => {
    const release = claimInstanceId("left");
    expect(() => claimInstanceId("left")).toThrow(/already used/);
    release();
    release();
    claimInstanceId("left")();
  });

  it("rejects ids that cannot key a registry", () => {
    expect(() => claimInstanceId("a::b")).toThrow(/must match/);
    expect(() => claimInstanceId("")).toThrow(/must match/);
  });
});

describe("buildInitialEntry", () => {
  it("opens the viewer mode on the studies, target first", () => {
    expect(buildInitialEntry(["1.2.3", "4.5"])).toBe(
      `/${VIEWER_CONFIG.modeRoute}?StudyInstanceUIDs=1.2.3,4.5`,
    );
  });

  it("refuses an empty list and non-UID values", () => {
    expect(() => buildInitialEntry([])).toThrow(/at least one/);
    expect(() => buildInitialEntry(["1.2&x=1"])).toThrow(/invalid/);
  });
});

describe("buildAppConfig", () => {
  /**
   * Single-frame retrieval follows `streamingDecode`: an uncompressed frame decoded while it is
   * still streaming in fails to load, so the viewer must not ask OHIF to stream when it is off.
   */
  it("decodes frames while streaming only as configured", () => {
    const [source] = buildAppConfig({
      origin: "https://localhost:3000",
      hardwareConcurrency: 4,
    }).dataSources;
    expect(
      source.configuration.stackRetrieveOptions.retrieveOptions.single
        .streaming,
    ).toBe(VIEWER_CONFIG.streamingDecode);
  });

  it("points one static DICOMweb source at this origin and caps decode workers", () => {
    const config = buildAppConfig({
      origin: "https://localhost:3000",
      hardwareConcurrency: 32,
    });
    const [source] = config.dataSources;
    expect(config.dataSources).toHaveLength(1);
    expect(source.sourceName).toBe(config.defaultDataSourceName);
    expect(source.configuration.wadoRoot).toBe(
      `https://localhost:3000${VIEWER_CONFIG.dicomwebPath}`,
    );
    expect(source.configuration.qidoRoot).toBe(source.configuration.wadoRoot);
    expect(source.configuration.staticWado).toBe(true);
    expect(config.maxNumberOfWebWorkers).toBe(VIEWER_CONFIG.maxWebWorkers);
    expect(
      buildAppConfig({ origin: "https://a.b", hardwareConcurrency: 0 })
        .maxNumberOfWebWorkers,
    ).toBe(1);
  });

  it("refuses an origin with a path", () => {
    expect(() =>
      buildAppConfig({ origin: "https://a.b/x", hardwareConcurrency: 4 }),
    ).toThrow(/origin/);
  });
});
