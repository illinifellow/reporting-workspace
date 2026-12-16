/**
 * The comparison prior: the newest prior of the target's body region, read from descriptions.
 * Breaks if a cervical prior is hung beside a lumbar target, if spine letters (`C T L spine`) stop
 * naming their regions, or if the older of two matching priors is chosen.
 */
import { comparisonPriorOf, regionsOf } from "@/modules/ohifext/comparison";
import type { ViewerStudy } from "@/modules/ohifext/reducer";

const study = (
  studyInstanceUid: string,
  description: string,
  role: ViewerStudy["role"],
): ViewerStudy => ({
  studyInstanceUid,
  accession: studyInstanceUid,
  studyDate: "2026-01-01",
  description,
  role,
});

describe("regionsOf", () => {
  it("reads region words and spine letters", () => {
    expect([...regionsOf("MRI LUMBAR SPINE WO CONTRAST")]).toEqual(["lumbar"]);
    expect([...regionsOf("MR C-SPINE")]).toEqual(["cervical"]);
    expect([...regionsOf("MRI C T L spine")].sort()).toEqual([
      "cervical",
      "lumbar",
      "thoracic",
    ]);
    expect([...regionsOf("Localizer")]).toEqual([]);
  });
});

describe("comparisonPriorOf", () => {
  it("takes the newest prior of the target's region", () => {
    const studies = [
      study("t", "MRI LUMBAR SPINE", "target"),
      study("cervical", "MRI CERVICAL SPINE", "prior"),
      study("newer", "MR L-SPINE", "prior"),
      study("older", "MRI LUMBAR SPINE", "prior"),
    ];
    expect(comparisonPriorOf(studies)?.studyInstanceUid).toBe("newer");
  });

  it("finds nothing without a prior of the same region or without a target", () => {
    expect(
      comparisonPriorOf([
        study("t", "MRI LUMBAR SPINE", "target"),
        study("p", "MRI CERVICAL SPINE", "prior"),
      ]),
    ).toBeNull();
    expect(
      comparisonPriorOf([study("p", "MRI LUMBAR SPINE", "prior")]),
    ).toBeNull();
  });
});
