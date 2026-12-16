/**
 * Demo snapshot conversion: reports become documents the server accepts, with our headings; anything
 * the server would refuse or that does not hang together stops the whole load; pixel labels land at
 * the right patient coordinates. Breaks if a heading synonym is lost, a non-Latin report or a dangling
 * reference slips into the seed, or the level map geometry is off. All data here is synthetic.
 */
import {
  convertLevelMap,
  convertReport,
  convertSnapshot,
  pixelToPatient,
  SNAPSHOT_CONFIG,
  SNAPSHOT_INPUT_SCHEMA,
  SnapshotError,
  type InstanceGeometry,
  type SnapshotInput,
} from "@/server/demo/snapshot";
import { checkDocument, type DocumentNode } from "@/server/report/document";

/** Sagittal slice at x = 10 mm: rows run head to feet, columns front to back, 0.5 mm pixels. */
const SAGITTAL: InstanceGeometry = {
  position: [10, -100, 100],
  orientation: [0, 1, 0, 0, 0, -1],
  spacing: [0.5, 0.5],
  rows: 400,
  columns: 400,
};

/** Axial slice at z = 40 mm, 1 mm pixels. */
const AXIAL: InstanceGeometry = {
  position: [-50, -50, 40],
  orientation: [1, 0, 0, 0, 1, 0],
  spacing: [1, 1],
  rows: 101,
  columns: 101,
};

const headingsOf = (document: DocumentNode) =>
  (document.content ?? [])
    .filter((node) => node.type === "heading")
    .map((node) => [node.content?.[0].text, node.attrs?.level]);

/** A one-case snapshot, valid as it stands. */
const buildInput = (): SnapshotInput =>
  SNAPSHOT_INPUT_SCHEMA.parse({
    patients: [
      {
        id: "pt-01",
        name: "Test Person",
        sex: "F",
        birthDate: "1970-06-15",
        weightKg: 60,
        mrn: "X1",
        clinicalHistory: "Back pain.",
      },
    ],
    studies: [
      {
        studyInstanceUid: "2.25.1",
        patientId: "pt-01",
        caseId: "case-01",
        role: "target",
        date: "2024-06-14",
        time: "080000",
        accession: "A1",
        region: "lumbar",
        description: "MRI LUMBAR SPINE",
        seriesCount: 1,
        instanceCount: 2,
        series: [
          {
            seriesInstanceUid: "2.25.11",
            plane: "sag",
            weighting: "t2",
            description: "SAG T2",
            instanceCount: 2,
            bytes: 10,
          },
        ],
      },
      {
        studyInstanceUid: "2.25.2",
        patientId: "pt-01",
        caseId: "case-01",
        role: "prior",
        date: "2022-01-01",
        time: "080000",
        accession: "A0",
        region: "lumbar",
        description: "MRI LUMBAR SPINE",
        seriesCount: 1,
        instanceCount: 1,
        series: [
          {
            seriesInstanceUid: "2.25.21",
            plane: "ax",
            weighting: "t2",
            description: "AX T2",
            instanceCount: 1,
            bytes: 10,
          },
        ],
      },
    ],
    cases: [
      {
        id: "case-01",
        patientId: "pt-01",
        region: "lumbar",
        severity: "mild",
        pathologySummary: "",
        targetStudyInstanceUid: "2.25.1",
        priors: [{ studyInstanceUid: "2.25.2", order: 1 }],
        status: "unread",
      },
    ],
    reports: [
      {
        caseId: "case-01",
        studyInstanceUid: "2.25.1",
        kind: "final",
        sections: [
          { heading: "EXAM", paragraphs: ["Lumbar spine"] },
          { heading: "FINDINGS", paragraphs: ["L4-L5: “mild” bulge.", ""] },
          { heading: "IMPRESSION:", paragraphs: ["1. Mild L4-L5 bulge."] },
        ],
        text: "",
      },
    ],
    series_level_maps: {
      "2.25.11": {
        studyInstanceUid: "2.25.1",
        instances: {
          "2.25.111": {
            frame: 1,
            level: null,
            labels: [{ text: "L4", kind: "vertebra", x: 100, y: 200 }],
          },
        },
      },
    },
  });

/** Geometry of the synthetic series. */
const readGeometry = (_study: string, series: string) =>
  new Map(series === "2.25.11" ? [["2.25.111", SAGITTAL]] : []);

describe("report conversion", () => {
  // The editor and the conclusion tools look for our heading names, not the source's.
  it("renames headings by synonym and normalises typographic quotes", () => {
    const result = convertReport(buildInput().reports[0], SNAPSHOT_CONFIG);
    if (!("document" in result)) throw new Error(result.problems.join("; "));
    expect(headingsOf(result.document)).toEqual([
      ["Exam", 2],
      ["Findings", 2],
      ["Conclusion", 2],
    ]);
    const { plainText } = checkDocument(result.document, null);
    expect(plainText).toContain('L4-L5: "mild" bulge.');
  });

  // Reports without a FINDINGS heading start their findings with a part (GENERAL, LEVELS).
  it("opens the parent section before a part heading", () => {
    const result = convertReport(
      {
        sections: [
          { heading: "GENERAL", paragraphs: ["Normal alignment."] },
          { heading: "LEVELS", paragraphs: ["L5-S1: normal."] },
          { heading: "IMPRESSION", paragraphs: ["Normal."] },
        ],
      },
      SNAPSHOT_CONFIG,
    );
    if (!("document" in result)) throw new Error(result.problems.join("; "));
    expect(headingsOf(result.document)).toEqual([
      ["Findings", 2],
      ["General", 3],
      ["Levels", 3],
      ["Conclusion", 2],
    ]);
  });

  // The server refuses non-Latin text, so such a prefill would be a report nobody can save.
  it("names unknown headings, non-Latin characters and a missing conclusion", () => {
    const result = convertReport(
      {
        sections: [
          { heading: "FINDINGS", paragraphs: ["Грыжа L4-L5."] },
          { heading: "ADDENDUM", paragraphs: ["Text."] },
        ],
      },
      SNAPSHOT_CONFIG,
    );
    expect("problems" in result && result.problems).toEqual([
      expect.stringContaining("non-Latin characters U+0413"),
      'unknown section heading "ADDENDUM"',
      'no "Conclusion" section',
    ]);
  });
});

describe("level maps", () => {
  // Pixel (column, row) must follow the DICOM orientation, or labels sit on the wrong vertebra.
  it("places a pixel by position, orientation and spacing", () => {
    expect(pixelToPatient(SAGITTAL, 100, 200)).toEqual([10, -50, 0]);
  });

  it("averages a structure over slices and maps axial levels to slice centres", () => {
    const sagittal = convertLevelMap(
      {
        a: {
          frame: 1,
          level: null,
          labels: [{ text: "L4-L5", kind: "disc", x: 0, y: 0 }],
        },
        b: {
          frame: 1,
          level: null,
          labels: [{ text: "L4-L5", kind: "disc", x: 0, y: 20 }],
        },
      },
      new Map([
        ["a", SAGITTAL],
        ["b", SAGITTAL],
      ]),
    );
    expect(sagittal).toEqual({
      labels: [{ label: "L4-L5", kind: "level", position: [10, -100, 95] }],
      missing: [],
    });
    const axial = convertLevelMap(
      {
        c: { frame: 1, level: "L4", labels: [] },
        d: { frame: 1, level: "L4-L5", labels: [] },
      },
      new Map([["c", AXIAL]]),
    );
    expect(axial).toEqual({
      labels: [{ label: "L4", kind: "vertebra", position: [0, 0, 40] }],
      missing: ["d"],
    });
  });
});

describe("snapshot conversion", () => {
  it("yields one unread case with its prior, a prefill the server accepts and a level map", () => {
    const snapshot = convertSnapshot(
      buildInput(),
      readGeometry,
      "snapshot-test",
    );
    expect(snapshot.cases).toHaveLength(1);
    expect(snapshot.cases[0]).toMatchObject({ status: "unread", latestSeq: 1 });
    expect(snapshot.casePriors).toEqual([
      {
        caseId: snapshot.cases[0].id,
        studyId: snapshot.studies[1].id,
        position: 0,
      },
    ]);
    expect(snapshot.patients[0].ageYears).toBe(53);
    const [version] = snapshot.reportVersions;
    expect(version).toMatchObject({ seq: 1, kind: "prefill" });
    expect(checkDocument(version.document, null).hash).toBe(
      version.documentHash,
    );
    expect(snapshot.seriesLevelMaps[0].labels).toEqual([
      { label: "L4", kind: "vertebra", position: [10, -50, 0] },
    ]);
    // Same input, same ids: a re-run replaces rows instead of adding new ones.
    expect(
      convertSnapshot(buildInput(), readGeometry, "snapshot-test"),
    ).toEqual(snapshot);
  });

  it("refuses the whole snapshot when anything is inconsistent", () => {
    const input = buildInput();
    input.cases[0].priors.push({ studyInstanceUid: "2.25.404", order: 2 });
    input.reports[0].sections.pop();
    input.studies[0].instanceCount = 3;
    expect(() => convertSnapshot(input, readGeometry, "snapshot-test")).toThrow(
      SnapshotError,
    );
    try {
      convertSnapshot(input, readGeometry, "snapshot-test");
    } catch (error) {
      expect((error as SnapshotError).problems).toEqual([
        "study A1: series or instance counts disagree with its series",
        "case-01: prior 2.25.404 missing or another patient's",
        'case-01 report: no "Conclusion" section',
      ]);
    }
  });
});
