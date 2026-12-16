/**
 * Phantom generator: deterministic, internally consistent, and every prefilled report passes the
 * server's document check. Breaks if a rerun produces other ids (seeds would drift), a study's files
 * are missing, or a prefill would be refused by the API.
 */
import { generatePhantomDataset } from "@/server/demo/phantom";
import { checkDocument } from "@/server/report/document";

const OPTIONS = { imageSize: 16, sagittalSlices: 3, axialSlices: 2 };

describe("phantom dataset", () => {
  const dataset = generatePhantomDataset(OPTIONS);

  it("is deterministic", () => {
    expect(generatePhantomDataset(OPTIONS).snapshot).toEqual(dataset.snapshot);
  });

  it("writes a series list, metadata and one frame per instance for every study", () => {
    for (const study of dataset.snapshot.studies) {
      const prefix = `dicom-web/studies/${study.studyInstanceUid}/series`;
      const keys = dataset.files
        .map((file) => file.key)
        .filter((key) => key.startsWith(prefix));
      expect(keys).toContain(`${prefix}/index.json`);
      expect(keys.filter((key) => key.endsWith("/metadata"))).toHaveLength(2);
      expect(keys.filter((key) => key.includes("/frames/"))).toHaveLength(
        study.instanceCount,
      );
    }
  });

  it("gives every case one prefilled version that the document check accepts", () => {
    expect(dataset.snapshot.reportVersions).toHaveLength(
      dataset.snapshot.cases.length,
    );
    for (const version of dataset.snapshot.reportVersions) {
      expect(version.kind).toBe("prefill");
      expect(checkDocument(version.document, null).plainText).toContain(
        "Conclusion",
      );
    }
  });

  it("covers both regions and cases with priors", () => {
    expect(
      new Set(dataset.snapshot.studies.map((study) => study.region)),
    ).toEqual(new Set(["lumbar", "cervical"]));
    expect(dataset.snapshot.casePriors.length).toBeGreaterThan(0);
  });
});
