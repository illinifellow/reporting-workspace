/**
 * Phantom dataset generator: synthetic spine MR cases for local runs and tests.
 *
 * Produces, deterministically and with no input data, a handful of cases (lumbar and cervical, some
 * with priors): fictional patients, studies with two series each (sagittal and axial T2), static
 * DICOMweb files (series list, DICOM JSON metadata, raw 16-bit frames), vertebra level maps of the
 * sagittal series, and a prefilled report per case. The images are geometric phantoms — a body
 * outline, vertebral bodies, discs and a spinal canal — not anatomy. Nothing produced here is
 * committed: it is written to storage and the `seed_*` tables at run time.
 */
import { createHash } from "node:crypto";
import type {
  seedCasePriors,
  seedCases,
  seedPatients,
  seedReportVersions,
  seedSeriesLevelMaps,
  seedStudies,
} from "@/server/db/schema";
import { DICOMWEB_STORAGE_PREFIX as DICOMWEB_PREFIX } from "@/server/storage";
import { checkDocument, type DocumentNode } from "@/server/report/document";

/** Rows of the `seed_*` tables. */
export interface SeedSnapshot {
  version: string;
  patients: (typeof seedPatients.$inferInsert)[];
  studies: (typeof seedStudies.$inferInsert)[];
  cases: (typeof seedCases.$inferInsert)[];
  casePriors: (typeof seedCasePriors.$inferInsert)[];
  reportVersions: (typeof seedReportVersions.$inferInsert)[];
  seriesLevelMaps: (typeof seedSeriesLevelMaps.$inferInsert)[];
}

/** One file for storage. */
export interface PhantomFile {
  key: string;
  bytes: Uint8Array<ArrayBuffer>;
  contentType: string;
}

/** The generated dataset. */
export interface PhantomDataset {
  snapshot: SeedSnapshot;
  files: PhantomFile[];
}

/** Generation options. */
export interface PhantomOptions {
  /** Image side in pixels (square). */
  imageSize: number;
  /** Slices of the sagittal series. */
  sagittalSlices: number;
  /** Slices of the axial series. */
  axialSlices: number;
}

/** Defaults: small images, enough slices to scroll. */
export const DEFAULT_PHANTOM_OPTIONS: PhantomOptions = {
  imageSize: 128,
  sagittalSlices: 11,
  axialSlices: 10,
};

/** Version label of the phantom snapshot. */
export const PHANTOM_SNAPSHOT_VERSION = "phantom-1";

/** Vertebra labels of the sagittal field of view, top to bottom, per region. */
const VERTEBRAE = {
  lumbar: ["T11", "T12", "L1", "L2", "L3", "L4", "L5", "S1"],
  cervical: ["C2", "C3", "C4", "C5", "C6", "C7", "T1", "T2"],
} as const;

/** One planned case. */
interface CasePlan {
  patient: string;
  sex: "F" | "M";
  ageYears: number;
  weightKg: number;
  region: "lumbar" | "cervical";
  history: string;
  studyDate: string;
  priorDates: string[];
  findings: string[];
  conclusion: string;
}

/** The cases. Patients are fictional characters: recognisable, attached to no real person. */
const CASE_PLANS: CasePlan[] = [
  {
    patient: "Jane Doe",
    sex: "F",
    ageYears: 52,
    weightKg: 64,
    region: "lumbar",
    history: "Low back pain radiating to the left leg for 6 weeks.",
    studyDate: "2026-11-30",
    priorDates: ["2025-10-14"],
    findings: [
      "Alignment is normal. Vertebral body heights are preserved.",
      "L4-L5: disc desiccation with a left paracentral protrusion contacting the descending left L5 nerve root. Mild left lateral recess narrowing.",
      "L5-S1: mild disc bulge without canal or foraminal stenosis.",
    ],
    conclusion:
      "Left paracentral L4-L5 protrusion contacting the left L5 nerve root, new since the prior study.",
  },
  {
    patient: "Sherlock Holmes",
    sex: "M",
    ageYears: 61,
    weightKg: 72,
    region: "lumbar",
    history: "Chronic low back pain, neurogenic claudication.",
    studyDate: "2026-12-02",
    priorDates: [],
    findings: [
      "Grade 1 anterolisthesis of L4 on L5.",
      "L4-L5: broad-based disc bulge and facet hypertrophy with moderate central canal stenosis.",
      "L3-L4: mild bilateral foraminal narrowing.",
    ],
    conclusion:
      "Moderate central canal stenosis at L4-L5 with grade 1 anterolisthesis.",
  },
  {
    patient: "Ellen Ripley",
    sex: "F",
    ageYears: 45,
    weightKg: 58,
    region: "cervical",
    history: "Neck pain and right arm paresthesia.",
    studyDate: "2026-12-05",
    priorDates: ["2026-03-18"],
    findings: [
      "Straightening of the cervical lordosis.",
      "C5-C6: right foraminal disc osteophyte complex with moderate right foraminal stenosis.",
      "C6-C7: small central protrusion without cord contact.",
    ],
    conclusion:
      "Moderate right C5-C6 foraminal stenosis, likely explaining the right arm symptoms.",
  },
  {
    patient: "Marty McFly",
    sex: "M",
    ageYears: 34,
    weightKg: 70,
    region: "cervical",
    history: "Neck pain after a fall from a skateboard.",
    studyDate: "2026-12-08",
    priorDates: [],
    findings: [
      "No fracture or ligamentous injury. Alignment is normal.",
      "Discs are preserved at every level. The cord is normal in caliber and signal.",
    ],
    conclusion: "No acute injury of the cervical spine.",
  },
  {
    patient: "Sarah Connor",
    sex: "F",
    ageYears: 39,
    weightKg: 61,
    region: "lumbar",
    history: "Follow-up of a known L5-S1 herniation, right sciatica.",
    studyDate: "2026-12-10",
    priorDates: ["2026-06-02", "2025-12-20"],
    findings: [
      "L5-S1: right paracentral extrusion compressing the right S1 nerve root, slightly smaller than before.",
      "L4-L5: normal disc height and signal.",
    ],
    conclusion:
      "Right L5-S1 extrusion compressing the right S1 nerve root, mildly decreased in size.",
  },
  {
    patient: "Atticus Finch",
    sex: "M",
    ageYears: 72,
    weightKg: 80,
    region: "cervical",
    history: "Gait imbalance and hand clumsiness.",
    studyDate: "2026-12-12",
    priorDates: ["2024-09-09"],
    findings: [
      "Multilevel spondylosis from C3 to C7.",
      "C4-C5: disc osteophyte complex with severe central canal stenosis and cord flattening. Faint T2 hyperintensity in the cord.",
      "C5-C6: moderate central canal stenosis.",
    ],
    conclusion:
      "Severe C4-C5 central canal stenosis with cord flattening and T2 signal change, compatible with myelopathy.",
  },
];

/**
 * Digest of a label, for deterministic ids.
 *
 * @param label - Input text.
 * @returns Hex SHA-256.
 */
const digest = (label: string): string =>
  createHash("sha256").update(label).digest("hex");

/**
 * Deterministic UUID (version 4 layout) from a label.
 *
 * @param label - Input text.
 * @returns A UUID.
 */
export const phantomUuid = (label: string): string => {
  const hex = digest(label);
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-4${hex.slice(13, 16)}-a${hex.slice(17, 20)}-${hex.slice(20, 32)}`;
};

/**
 * Deterministic DICOM UID under the `2.25` root.
 *
 * @param label - Input text.
 * @returns A UID of at most 64 characters.
 */
export const phantomDicomUid = (label: string): string =>
  `2.25.${BigInt(`0x${digest(label).slice(0, 30)}`).toString()}`;

/**
 * Small deterministic noise generator (mulberry32).
 *
 * @param seed - 32-bit seed.
 * @returns A function returning numbers in [0, 1).
 */
const createNoise = (seed: number) => {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let value = state;
    value = Math.imul(value ^ (value >>> 15), value | 1);
    value ^= value + Math.imul(value ^ (value >>> 7), value | 61);
    return ((value ^ (value >>> 14)) >>> 0) / 4294967296;
  };
};

/** Geometry of one series. */
interface SeriesPlan {
  label: string;
  description: string;
  plane: "sagittal" | "axial";
  seriesNumber: number;
}

/** The two series of every study. */
const SERIES_PLANS: SeriesPlan[] = [
  { label: "sag", description: "Sag T2", plane: "sagittal", seriesNumber: 1 },
  { label: "ax", description: "Ax T2", plane: "axial", seriesNumber: 2 },
];

/** Field of view in millimetres, per plane. */
const FIELD_OF_VIEW_MM = { sagittal: 280, axial: 180 } as const;

/**
 * Draws one phantom frame.
 *
 * @param plane - Sagittal or axial.
 * @param size - Image side.
 * @param sliceRatio - Position of the slice across its series, −1 (first) to 1 (last).
 * @param vertebraCount - Vertebrae drawn on a sagittal frame.
 * @param seed - Noise seed.
 * @returns Little-endian unsigned 16-bit pixels.
 */
const drawFrame = (
  plane: "sagittal" | "axial",
  size: number,
  sliceRatio: number,
  vertebraCount: number,
  seed: number,
): Uint8Array<ArrayBuffer> => {
  const pixels = new Uint16Array(size * size);
  const noise = createNoise(seed);
  const centre = size / 2;
  const fade = 1 - 0.5 * Math.abs(sliceRatio);
  for (let row = 0; row < size; row += 1)
    for (let column = 0; column < size; column += 1) {
      let value = 40 + noise() * 30;
      if (plane === "sagittal") {
        const inBody = Math.abs(column - centre) < size * 0.36;
        if (inBody) value = 280 + noise() * 40;
        const pitch = size / vertebraCount;
        const offset = row % pitch;
        const inColumn = column > centre - size * 0.18 && column < centre;
        if (inColumn) value = offset < pitch * 0.72 ? 820 * fade : 1250 * fade;
        if (column >= centre + size * 0.02 && column < centre + size * 0.1)
          value = 1500 * fade;
      } else {
        const distance = (dx: number, dy: number) =>
          Math.hypot(column - dx, row - dy);
        if (distance(centre, centre) < size * 0.4) value = 280 + noise() * 40;
        if (distance(centre, centre - size * 0.08) < size * 0.14) value = 820;
        if (distance(centre, centre + size * 0.12) < size * 0.06) value = 1500;
      }
      pixels[row * size + column] = Math.round(value);
    }
  return new Uint8Array(pixels.buffer, pixels.byteOffset, pixels.byteLength);
};

/** A DICOM JSON attribute. */
type DicomAttribute = { vr: string; Value?: unknown[]; BulkDataURI?: string };

/**
 * Builds a DICOM JSON attribute.
 *
 * @param vr - Value representation.
 * @param values - Values.
 * @returns The attribute.
 */
const attribute = (vr: string, ...values: unknown[]): DicomAttribute => ({
  vr,
  Value: values,
});

/**
 * Builds the dataset.
 *
 * @param options - Image size and slice counts.
 * @returns Snapshot rows and storage files.
 */
export const generatePhantomDataset = (
  options: PhantomOptions = DEFAULT_PHANTOM_OPTIONS,
): PhantomDataset => {
  const snapshot: SeedSnapshot = {
    version: PHANTOM_SNAPSHOT_VERSION,
    patients: [],
    studies: [],
    cases: [],
    casePriors: [],
    reportVersions: [],
    seriesLevelMaps: [],
  };
  const files: PhantomFile[] = [];
  const encoder = new TextEncoder();
  CASE_PLANS.forEach((plan, caseIndex) => {
    const patientId = phantomUuid(`patient:${plan.patient}`);
    const birthYear = Number(plan.studyDate.slice(0, 4)) - plan.ageYears;
    snapshot.patients.push({
      id: patientId,
      displayName: plan.patient,
      sex: plan.sex,
      birthDate: `${birthYear}-0${(caseIndex % 9) + 1}-1${caseIndex % 9}`,
      ageYears: plan.ageYears,
      weightKg: plan.weightKg,
      clinicalHistory: plan.history,
    });
    const studyIds = [plan.studyDate, ...plan.priorDates].map(
      (studyDate, studyIndex) => {
        const studyLabel = `study:${plan.patient}:${studyDate}`;
        const studyId = phantomUuid(studyLabel);
        const studyUid = phantomDicomUid(studyLabel);
        const seriesList: unknown[] = [];
        let instanceCount = 0;
        for (const seriesPlan of SERIES_PLANS) {
          const slices =
            seriesPlan.plane === "sagittal"
              ? options.sagittalSlices
              : options.axialSlices;
          const seriesUid = phantomDicomUid(
            `${studyLabel}:${seriesPlan.label}`,
          );
          const spacing =
            FIELD_OF_VIEW_MM[seriesPlan.plane] / options.imageSize;
          const orientation =
            seriesPlan.plane === "sagittal"
              ? [0, 1, 0, 0, 0, -1]
              : [1, 0, 0, 0, 1, 0];
          const metadata: unknown[] = [];
          for (let slice = 0; slice < slices; slice += 1) {
            const ratio = slices > 1 ? (slice / (slices - 1)) * 2 - 1 : 0;
            const location =
              ratio * (seriesPlan.plane === "sagittal" ? 20 : 60);
            const position =
              seriesPlan.plane === "sagittal"
                ? [location, -140, 140]
                : [-90, -90, location];
            const sopUid = phantomDicomUid(
              `${studyLabel}:${seriesPlan.label}:${slice}`,
            );
            const frame = drawFrame(
              seriesPlan.plane,
              options.imageSize,
              ratio,
              VERTEBRAE[plan.region].length,
              caseIndex * 1000 + studyIndex * 100 + slice,
            );
            files.push({
              key: `${DICOMWEB_PREFIX}/studies/${studyUid}/series/${seriesUid}/instances/${sopUid}/frames/1`,
              bytes: frame,
              contentType: "application/octet-stream",
            });
            metadata.push({
              "00080016": attribute("UI", "1.2.840.10008.5.1.4.1.1.4"),
              "00080018": attribute("UI", sopUid),
              "00080020": attribute("DA", studyDate.replaceAll("-", "")),
              "00080060": attribute("CS", "MR"),
              "0008103E": attribute("LO", seriesPlan.description),
              "00083002": attribute("UI", "1.2.840.10008.1.2.1"),
              "00100010": attribute("PN", {
                Alphabetic: plan.patient.replace(" ", "^"),
              }),
              "00180050": attribute("DS", 4),
              "0020000D": attribute("UI", studyUid),
              "0020000E": attribute("UI", seriesUid),
              "00200011": attribute("IS", seriesPlan.seriesNumber),
              "00200013": attribute("IS", slice + 1),
              "00200032": attribute("DS", ...position),
              "00200037": attribute("DS", ...orientation),
              "00201041": attribute("DS", location),
              "00280002": attribute("US", 1),
              "00280004": attribute("CS", "MONOCHROME2"),
              "00280010": attribute("US", options.imageSize),
              "00280011": attribute("US", options.imageSize),
              "00280030": attribute("DS", spacing, spacing),
              "00280100": attribute("US", 16),
              "00280101": attribute("US", 16),
              "00280102": attribute("US", 15),
              "00280103": attribute("US", 0),
              "00281050": attribute("DS", 800),
              "00281051": attribute("DS", 1600),
              "7FE00010": {
                vr: "OW",
                BulkDataURI: `instances/${sopUid}/frames`,
              },
            });
          }
          instanceCount += slices;
          files.push({
            key: `${DICOMWEB_PREFIX}/studies/${studyUid}/series/${seriesUid}/metadata`,
            bytes: encoder.encode(JSON.stringify(metadata)),
            contentType: "application/dicom+json",
          });
          seriesList.push({
            "0020000D": attribute("UI", studyUid),
            "0020000E": attribute("UI", seriesUid),
            "00080060": attribute("CS", "MR"),
            "0008103E": attribute("LO", seriesPlan.description),
            "00200011": attribute("IS", seriesPlan.seriesNumber),
            "00201209": attribute("IS", slices),
          });
          if (seriesPlan.plane === "sagittal") {
            const labels = VERTEBRAE[plan.region];
            const pitchMm = FIELD_OF_VIEW_MM.sagittal / labels.length;
            snapshot.seriesLevelMaps.push({
              id: phantomUuid(`levels:${seriesUid}`),
              studyInstanceUid: studyUid,
              seriesInstanceUid: seriesUid,
              labels: labels.flatMap((label, index) => {
                const centre = 140 - pitchMm * (index + 0.36);
                const vertebra = {
                  label,
                  kind: "vertebra",
                  position: [0, -20, centre],
                };
                const next = labels[index + 1];
                return next
                  ? [
                      vertebra,
                      {
                        label: `${label}-${next}`,
                        kind: "level",
                        position: [0, -20, centre - pitchMm * 0.5],
                      },
                    ]
                  : [vertebra];
              }),
            });
          }
        }
        files.push({
          key: `${DICOMWEB_PREFIX}/studies/${studyUid}/series/index.json`,
          bytes: encoder.encode(JSON.stringify(seriesList)),
          contentType: "application/dicom+json",
        });
        snapshot.studies.push({
          id: studyId,
          studyInstanceUid: studyUid,
          patientId,
          accession: `PH${String(caseIndex + 1).padStart(3, "0")}${String(studyIndex).padStart(2, "0")}`,
          studyDate,
          region: plan.region,
          modality: "MR",
          description: `MRI ${plan.region} spine without contrast`,
          seriesCount: SERIES_PLANS.length,
          instanceCount,
        });
        return studyId;
      },
    );
    const caseId = phantomUuid(`case:${plan.patient}`);
    snapshot.cases.push({
      id: caseId,
      targetStudyId: studyIds[0],
      status: "unread",
      latestSeq: 1,
    });
    studyIds
      .slice(1)
      .forEach((studyId, position) =>
        snapshot.casePriors.push({ caseId, studyId, position }),
      );
    const document = buildReportDocument(plan);
    const checked = checkDocument(document, null);
    snapshot.reportVersions.push({
      id: phantomUuid(`prefill:${caseId}`),
      caseId,
      seq: 1,
      kind: "prefill",
      stats: {
        words: checked.words,
        charsDelta: checked.plainText.length,
        keyImagesAdded: 0,
        keyImagesRemoved: 0,
      },
      document,
      plainText: checked.plainText,
      documentHash: checked.hash,
    });
  });
  return { snapshot, files };
};

/**
 * Builds the prefilled report of a case: History, Findings, then Conclusion (the sections a report
 * needs to pass the sign checks).
 *
 * @param plan - The case.
 * @returns A ProseMirror document.
 */
const buildReportDocument = (plan: CasePlan): DocumentNode => {
  const heading = (text: string): DocumentNode => ({
    type: "heading",
    attrs: { level: 2 },
    content: [{ type: "text", text }],
  });
  const paragraph = (text: string): DocumentNode => ({
    type: "paragraph",
    content: [{ type: "text", text }],
  });
  return {
    type: "doc",
    content: [
      heading("History"),
      paragraph(plan.history),
      heading("Findings"),
      ...plan.findings.map(paragraph),
      heading("Conclusion"),
      paragraph(plan.conclusion),
    ],
  };
};
