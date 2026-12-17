/**
 * Phantom dataset generator: synthetic spine MR cases for local runs and tests.
 *
 * Produces, deterministically and with no input data, a handful of cases (lumbar and cervical, some
 * with priors): fictional patients, studies with two series each (sagittal and axial T2), static
 * DICOMweb files (series list, DICOM JSON metadata, raw 16-bit frames), vertebra level maps of the
 * sagittal series, and a prefilled report per case. The images are geometric phantoms — a body
 * outline, vertebral bodies, discs and a spinal canal — not anatomy. Nothing produced here is
 * committed: it is written to storage and the `seed_*` tables at run time. The cases, their series,
 * the vertebrae per region and the field of view are declared in `phantom.yaml`.
 */
import { createHash } from "node:crypto";
import { z } from "zod";
import { parseConfig } from "@/config";
import { caseIdFromBytes } from "@/modules/case/id";
import rawPhantomPlan from "@/server/demo/phantom.yaml";
import {
  studyRegion,
  type seedCasePriors,
  type seedCases,
  type seedPatients,
  type seedReportVersions,
  type seedSeriesLevelMaps,
  type seedStudies,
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

/** A `YYYY-MM-DD` date. */
const DATE_SCHEMA = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);

/** The plans of `phantom.yaml`: regions, series, field of view and cases. */
const PHANTOM_PLAN = parseConfig(
  z
    .object({
      vertebrae: z.record(z.string().min(1), z.array(z.string().min(1)).min(2)),
      series: z
        .array(
          z
            .object({
              label: z.string().regex(/^[a-z]+$/),
              description: z.string().min(1),
              plane: z.enum(["sagittal", "axial"]),
              seriesNumber: z.number().int().positive(),
            })
            .strict(),
        )
        .min(1),
      fieldOfViewMm: z
        .object({
          sagittal: z.number().positive(),
          axial: z.number().positive(),
        })
        .strict(),
      cases: z
        .array(
          z
            .object({
              patient: z.string().min(1),
              sex: z.enum(["F", "M"]),
              ageYears: z.number().int().positive(),
              weightKg: z.number().positive(),
              region: z.enum(studyRegion.enumValues),
              history: z.string().min(1),
              studyDate: DATE_SCHEMA,
              priorDates: z.array(DATE_SCHEMA),
              findings: z.array(z.string().min(1)).min(1),
              conclusion: z.string().min(1),
            })
            .strict(),
        )
        .min(1),
    })
    .strict()
    .refine(
      ({ vertebrae, cases }) =>
        cases.every(({ region }) => region in vertebrae),
      "a case's region has its vertebrae",
    ),
  rawPhantomPlan,
  "server/demo/phantom.yaml",
);

/** One planned case. */
type CasePlan = (typeof PHANTOM_PLAN.cases)[number];

/** Vertebra labels of the sagittal field of view, top to bottom, per region. */
const VERTEBRAE = PHANTOM_PLAN.vertebrae;

/** The cases. */
const CASE_PLANS = PHANTOM_PLAN.cases;

/** The series of every study. */
const SERIES_PLANS = PHANTOM_PLAN.series;

/** Field of view in millimetres, per plane. */
const FIELD_OF_VIEW_MM = PHANTOM_PLAN.fieldOfViewMm;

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
 * Deterministic case id (`modules/case/id`) from a label, so a reseed keeps every address.
 *
 * @param label - Input text.
 * @returns A case id.
 */
export const phantomCaseId = (label: string): string =>
  caseIdFromBytes(
    Buffer.concat([
      createHash("sha256").update(label).digest(),
      createHash("sha256").update(`${label}:more`).digest(),
    ]),
  );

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
    const caseId = phantomCaseId(`case:${plan.patient}`);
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
