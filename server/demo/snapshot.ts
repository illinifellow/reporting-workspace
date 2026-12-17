/**
 * Conversion of the private demo snapshot into `seed_*` rows.
 *
 * The snapshot (`snapshot.json` beside a `dicomweb/` folder, kept outside git) carries patients,
 * studies with their series, cases with priors, the radiologists' final reports as sections of
 * paragraphs, and level maps as per-slice labels in image pixels. This module validates it, turns each
 * report into the report document format (headings renamed by `server/demo/snapshot.yaml`, typographic
 * characters normalised, then the server's own document and Latin-only check), and turns pixel labels
 * into patient-coordinate positions using the series' DICOM metadata. Every problem found is collected
 * and thrown at once, so nothing half-valid is ever written. Ids are deterministic, so a re-run yields
 * the same rows.
 */
import { createHash } from "node:crypto";
import { z } from "zod";
import { parseConfig } from "@/config";
import {
  phantomCaseId,
  phantomUuid,
  type SeedSnapshot,
} from "@/server/demo/phantom";
import rawSnapshotConfig from "@/server/demo/snapshot.yaml";
import {
  checkDocument,
  isLatinText,
  type DocumentNode,
} from "@/server/report/document";

const HEADING_RULE_SCHEMA = z
  .object({
    title: z.string().min(1),
    level: z.union([z.literal(2), z.literal(3)]),
    within: z.string().min(1).optional(),
  })
  .strict();

const SNAPSHOT_CONFIG_SCHEMA = z
  .object({
    headings: z.record(z.string(), HEADING_RULE_SCHEMA),
    requiredHeadings: z.array(z.string().min(1)),
    replacements: z.record(z.string().length(1), z.string()),
  })
  .strict();

/** Conversion rules: heading synonyms, required headings, character replacements. */
export type SnapshotConfig = z.infer<typeof SNAPSHOT_CONFIG_SCHEMA>;

/** The rules of `server/demo/snapshot.yaml`. */
export const SNAPSHOT_CONFIG: SnapshotConfig = parseConfig(
  SNAPSHOT_CONFIG_SCHEMA,
  rawSnapshotConfig,
  "server/demo/snapshot.yaml",
);

const DATE_SCHEMA = z.iso.date();

const SERIES_SCHEMA = z
  .object({
    seriesInstanceUid: z.string().min(1),
    plane: z.string(),
    weighting: z.string(),
    description: z.string(),
    instanceCount: z.number().int().positive(),
    bytes: z.number().int().nonnegative(),
  })
  .strict();

const PIXEL_LABEL_SCHEMA = z
  .object({
    text: z.string().min(1),
    kind: z.enum(["vertebra", "disc"]),
    x: z.number(),
    y: z.number(),
  })
  .strict();

/** Schema of `snapshot.json`. */
export const SNAPSHOT_INPUT_SCHEMA = z
  .object({
    patients: z.array(
      z
        .object({
          id: z.string().min(1),
          name: z.string().min(1),
          sex: z.enum(["F", "M", "O"]),
          birthDate: DATE_SCHEMA,
          weightKg: z.number().positive(),
          mrn: z.string(),
          clinicalHistory: z.string(),
        })
        .strict(),
    ),
    studies: z.array(
      z
        .object({
          studyInstanceUid: z.string().min(1),
          patientId: z.string().min(1),
          caseId: z.string().min(1),
          role: z.enum(["target", "prior"]),
          date: DATE_SCHEMA,
          time: z.string(),
          accession: z.string().min(1),
          region: z.enum(["lumbar", "cervical"]),
          description: z.string().min(1),
          seriesCount: z.number().int().positive(),
          instanceCount: z.number().int().positive(),
          series: z.array(SERIES_SCHEMA).min(1),
        })
        .strict(),
    ),
    cases: z.array(
      z
        .object({
          id: z.string().min(1),
          patientId: z.string().min(1),
          region: z.enum(["lumbar", "cervical"]),
          severity: z.string(),
          pathologySummary: z.string(),
          targetStudyInstanceUid: z.string().min(1),
          priors: z.array(
            z
              .object({
                studyInstanceUid: z.string().min(1),
                order: z.number().int().positive(),
              })
              .strict(),
          ),
          status: z.literal("unread"),
        })
        .strict(),
    ),
    reports: z.array(
      z
        .object({
          caseId: z.string().min(1),
          studyInstanceUid: z.string().min(1),
          kind: z.literal("final"),
          sections: z
            .array(
              z
                .object({
                  heading: z.string().min(1),
                  paragraphs: z.array(z.string()),
                })
                .strict(),
            )
            .min(1),
          text: z.string(),
        })
        .strict(),
    ),
    series_level_maps: z.record(
      z.string(),
      z
        .object({
          studyInstanceUid: z.string().min(1),
          instances: z.record(
            z.string(),
            z
              .object({
                frame: z.number().int().positive(),
                level: z.string().min(1).nullable(),
                labels: z.array(PIXEL_LABEL_SCHEMA),
              })
              .strict(),
          ),
        })
        .strict(),
    ),
  })
  .strict();

/** The parsed `snapshot.json`. */
export type SnapshotInput = z.infer<typeof SNAPSHOT_INPUT_SCHEMA>;

/** Geometry of one instance, read from its DICOM JSON metadata. */
export interface InstanceGeometry {
  /** Image Position (Patient), mm. */
  position: [number, number, number];
  /** Image Orientation (Patient): row direction cosines, then column direction cosines. */
  orientation: [number, number, number, number, number, number];
  /** Pixel Spacing: between rows, then between columns, mm. */
  spacing: [number, number];
  rows: number;
  columns: number;
}

/**
 * Reads the geometry of every instance of a series.
 *
 * @param studyInstanceUid - Study UID.
 * @param seriesInstanceUid - Series UID.
 * @returns Geometry by SOP Instance UID.
 */
export type SeriesGeometryReader = (
  studyInstanceUid: string,
  seriesInstanceUid: string,
) => Map<string, InstanceGeometry>;

/** Thrown with every problem of a snapshot, one per line. */
export class SnapshotError extends Error {
  override name = "SnapshotError";

  /**
   * @param problems - What is wrong, each naming the case or object it concerns.
   */
  constructor(readonly problems: string[]) {
    super(`The snapshot cannot be loaded:\n- ${problems.join("\n- ")}`);
  }
}

/** Number values of a DICOM JSON attribute, or `undefined` when absent. */
const numbersOf = (
  instance: Record<string, { Value?: unknown[] } | undefined>,
  tag: string,
): number[] | undefined => instance[tag]?.Value?.map(Number);

/**
 * Extracts instance geometry from a DICOM JSON metadata array (WADO-RS series metadata).
 *
 * @param metadata - The parsed metadata file.
 * @returns Geometry by SOP Instance UID; instances lacking a geometry attribute are left out.
 */
export const readInstanceGeometry = (
  metadata: unknown,
): Map<string, InstanceGeometry> => {
  const result = new Map<string, InstanceGeometry>();
  if (!Array.isArray(metadata)) return result;
  for (const instance of metadata as Record<
    string,
    { Value?: unknown[] } | undefined
  >[]) {
    const sopInstanceUid = instance["00080018"]?.Value?.[0];
    const position = numbersOf(instance, "00200032");
    const orientation = numbersOf(instance, "00200037");
    const spacing = numbersOf(instance, "00280030");
    const rows = numbersOf(instance, "00280010")?.[0];
    const columns = numbersOf(instance, "00280011")?.[0];
    if (
      typeof sopInstanceUid !== "string" ||
      position?.length !== 3 ||
      orientation?.length !== 6 ||
      spacing?.length !== 2 ||
      !rows ||
      !columns
    )
      continue;
    result.set(sopInstanceUid, {
      position: position as InstanceGeometry["position"],
      orientation: orientation as InstanceGeometry["orientation"],
      spacing: spacing as InstanceGeometry["spacing"],
      rows,
      columns,
    });
  }
  return result;
};

/**
 * Patient-coordinate point of an image pixel (DICOM PS3.3 C.7.6.2.1.1).
 *
 * @param geometry - Instance geometry.
 * @param column - Pixel column (x), may be fractional.
 * @param row - Pixel row (y), may be fractional.
 * @returns `[x, y, z]` in mm, rounded to 0.1 mm.
 */
export const pixelToPatient = (
  geometry: InstanceGeometry,
  column: number,
  row: number,
): [number, number, number] => {
  const { position, orientation, spacing } = geometry;
  return [0, 1, 2].map(
    (axis) =>
      Math.round(
        (position[axis] +
          orientation[axis] * column * spacing[1] +
          orientation[axis + 3] * row * spacing[0]) *
          10,
      ) / 10,
  ) as [number, number, number];
};

/** One label of a level map row: what `series_level_maps.labels` holds. */
export interface LevelLabel {
  label: string;
  kind: "vertebra" | "level";
  position: [number, number, number];
}

/**
 * Converts the per-slice labels of one series into level map labels in patient coordinates.
 *
 * Pixel labels (sagittal slices) become their structure's mean position over the slices showing it;
 * `disc` becomes `level`. An axial slice's `level` becomes the mean centre of the slices carrying it,
 * a `level` when it names two vertebrae (`L4-L5`), else a `vertebra`. Labels are ordered head to feet.
 *
 * @param instances - The snapshot's per-instance entries of the series.
 * @param geometry - Geometry of the series' instances.
 * @returns Labels, and the SOP UIDs whose geometry was missing.
 */
export const convertLevelMap = (
  instances: SnapshotInput["series_level_maps"][string]["instances"],
  geometry: Map<string, InstanceGeometry>,
): { labels: LevelLabel[]; missing: string[] } => {
  const sums = new Map<
    string,
    { label: string; kind: LevelLabel["kind"]; total: number[]; count: number }
  >();
  const add = (label: string, kind: LevelLabel["kind"], point: number[]) => {
    const key = `${kind}:${label}`;
    const entry = sums.get(key) ?? { label, kind, total: [0, 0, 0], count: 0 };
    point.forEach((value, axis) => (entry.total[axis] += value));
    entry.count += 1;
    sums.set(key, entry);
  };
  const missing: string[] = [];
  for (const [sopInstanceUid, entry] of Object.entries(instances)) {
    if (!entry.level && entry.labels.length === 0) continue;
    const instanceGeometry = geometry.get(sopInstanceUid);
    if (!instanceGeometry) {
      missing.push(sopInstanceUid);
      continue;
    }
    for (const label of entry.labels)
      add(
        label.text,
        label.kind === "disc" ? "level" : "vertebra",
        pixelToPatient(instanceGeometry, label.x, label.y),
      );
    if (entry.level)
      add(
        entry.level,
        entry.level.includes("-") ? "level" : "vertebra",
        pixelToPatient(
          instanceGeometry,
          (instanceGeometry.columns - 1) / 2,
          (instanceGeometry.rows - 1) / 2,
        ),
      );
  }
  const labels = [...sums.values()]
    .map(({ label, kind, total, count }) => ({
      label,
      kind,
      position: total.map(
        (value) => Math.round((value / count) * 10) / 10,
      ) as LevelLabel["position"],
    }))
    .sort((first, second) => second.position[2] - first.position[2]);
  return { labels, missing };
};

/**
 * Replaces the configured typographic characters.
 *
 * @param text - Report text.
 * @param config - Conversion rules.
 * @returns The text with every configured character replaced.
 */
export const normaliseText = (text: string, config: SnapshotConfig): string =>
  [...text]
    .map((character) => config.replacements[character] ?? character)
    .join("");

/**
 * Converts one report into a report document.
 *
 * Each section becomes a heading (renamed by the configured synonyms, a level-3 part preceded by its
 * section when that is not open yet) followed by one paragraph per non-empty paragraph.
 *
 * @param report - The snapshot report.
 * @param config - Conversion rules.
 * @returns The document, or the problems that keep it out (unknown heading, missing required
 *   heading, characters outside the Latin-only set).
 */
export const convertReport = (
  report: Pick<SnapshotInput["reports"][number], "sections">,
  config: SnapshotConfig,
): { document: DocumentNode } | { problems: string[] } => {
  const problems: string[] = [];
  const content: DocumentNode[] = [];
  const opened = new Set<string>();
  const heading = (title: string, level: 2 | 3): DocumentNode => ({
    type: "heading",
    attrs: { level },
    content: [{ type: "text", text: title }],
  });
  for (const section of report.sections) {
    const name = section.heading.trim().replace(/:$/, "").toUpperCase();
    const rule = config.headings[name];
    if (!rule) {
      problems.push(`unknown section heading "${section.heading}"`);
      continue;
    }
    if (rule.within && !opened.has(rule.within)) {
      content.push(heading(rule.within, 2));
      opened.add(rule.within);
    }
    if (rule.level === 2) opened.add(rule.title);
    content.push(heading(rule.title, rule.level));
    for (const paragraph of section.paragraphs) {
      const text = normaliseText(paragraph, config).trim();
      if (!text) continue;
      if (!isLatinText(text))
        problems.push(
          `non-Latin characters ${[
            ...new Set(
              [...text].filter((character) => !isLatinText(character)),
            ),
          ]
            .map(
              (character) =>
                `U+${character.codePointAt(0)?.toString(16).toUpperCase().padStart(4, "0")}`,
            )
            .join(", ")} in section "${section.heading}"`,
        );
      content.push({ type: "paragraph", content: [{ type: "text", text }] });
    }
  }
  for (const required of config.requiredHeadings)
    if (!opened.has(required)) problems.push(`no "${required}" section`);
  return problems.length
    ? { problems }
    : { document: { type: "doc", content } };
};

/**
 * Whole years between a birth date and a later date.
 *
 * @param birthDate - `YYYY-MM-DD`.
 * @param onDate - `YYYY-MM-DD`.
 * @returns Age in completed years.
 */
const ageOn = (birthDate: string, onDate: string): number => {
  const [birthYear, birthMonthDay] = [
    Number(birthDate.slice(0, 4)),
    birthDate.slice(5),
  ];
  const [year, monthDay] = [Number(onDate.slice(0, 4)), onDate.slice(5)];
  return year - birthYear - (monthDay < birthMonthDay ? 1 : 0);
};

/**
 * Converts a parsed snapshot into `seed_*` rows.
 *
 * @param input - The snapshot, already parsed by {@link SNAPSHOT_INPUT_SCHEMA}.
 * @param readGeometry - Reader of series geometry, for the level maps.
 * @param version - Version label stored in `meta.seed_version`.
 * @param config - Conversion rules (defaults to `server/demo/snapshot.yaml`).
 * @returns The rows: every case `unread` with one prefilled version (seq 1), priors in order.
 * @throws SnapshotError listing every inconsistency (dangling references, wrong counts, a report that
 *   fails the conversion or the server's document check, level labels without geometry).
 */
export const convertSnapshot = (
  input: SnapshotInput,
  readGeometry: SeriesGeometryReader,
  version: string,
  config: SnapshotConfig = SNAPSHOT_CONFIG,
): SeedSnapshot => {
  const problems: string[] = [];
  const snapshot: SeedSnapshot = {
    version,
    patients: [],
    studies: [],
    cases: [],
    casePriors: [],
    reportVersions: [],
    seriesLevelMaps: [],
  };
  const patientIds = new Map(
    input.patients.map((patient) => [
      patient.id,
      phantomUuid(`snapshot:patient:${patient.id}`),
    ]),
  );
  const studies = new Map(
    input.studies.map((study) => [study.studyInstanceUid, study]),
  );
  const studyId = (uid: string) => phantomUuid(`snapshot:study:${uid}`);
  for (const study of input.studies) {
    const patientId = patientIds.get(study.patientId);
    if (!patientId)
      problems.push(
        `study ${study.accession}: unknown patient ${study.patientId}`,
      );
    const instances = study.series.reduce(
      (total, series) => total + series.instanceCount,
      0,
    );
    if (
      study.seriesCount !== study.series.length ||
      study.instanceCount !== instances
    )
      problems.push(
        `study ${study.accession}: series or instance counts disagree with its series`,
      );
    snapshot.studies.push({
      id: studyId(study.studyInstanceUid),
      studyInstanceUid: study.studyInstanceUid,
      patientId: patientId ?? "",
      accession: study.accession,
      studyDate: study.date,
      region: study.region,
      modality: "MR",
      description: study.description,
      seriesCount: study.series.length,
      instanceCount: instances,
    });
  }
  const targetDates = new Map<string, string>();
  const reports = new Map(
    input.reports.map((report) => [report.caseId, report]),
  );
  for (const inputCase of input.cases) {
    const target = studies.get(inputCase.targetStudyInstanceUid);
    if (
      !target ||
      target.role !== "target" ||
      target.patientId !== inputCase.patientId
    ) {
      problems.push(
        `${inputCase.id}: target study missing or not this patient's target`,
      );
      continue;
    }
    targetDates.set(inputCase.patientId, target.date);
    const caseId = phantomCaseId(`snapshot:case:${inputCase.id}`);
    snapshot.cases.push({
      id: caseId,
      targetStudyId: studyId(target.studyInstanceUid),
      status: "unread",
      latestSeq: 1,
    });
    [...inputCase.priors]
      .sort((first, second) => first.order - second.order)
      .forEach((prior, position) => {
        const priorStudy = studies.get(prior.studyInstanceUid);
        if (!priorStudy || priorStudy.patientId !== inputCase.patientId)
          problems.push(
            `${inputCase.id}: prior ${prior.studyInstanceUid} missing or another patient's`,
          );
        else
          snapshot.casePriors.push({
            caseId,
            studyId: studyId(prior.studyInstanceUid),
            position,
          });
      });
    const report = reports.get(inputCase.id);
    if (!report || report.studyInstanceUid !== target.studyInstanceUid) {
      problems.push(`${inputCase.id}: no final report for the target study`);
      continue;
    }
    const converted = convertReport(report, config);
    if ("problems" in converted) {
      problems.push(
        ...converted.problems.map(
          (problem) => `${inputCase.id} report: ${problem}`,
        ),
      );
      continue;
    }
    try {
      const checked = checkDocument(converted.document, null);
      snapshot.reportVersions.push({
        id: phantomUuid(`snapshot:prefill:${inputCase.id}`),
        caseId,
        seq: 1,
        kind: "prefill",
        stats: {
          words: checked.words,
          charsDelta: checked.plainText.length,
          keyImagesAdded: 0,
          keyImagesRemoved: 0,
        },
        document: converted.document,
        plainText: checked.plainText,
        documentHash: checked.hash,
      });
    } catch (error) {
      problems.push(
        `${inputCase.id} report: refused by the document check (${(error as Error).message})`,
      );
    }
  }
  for (const patient of input.patients) {
    const targetDate = targetDates.get(patient.id);
    if (!targetDate) problems.push(`patient ${patient.id}: no case`);
    snapshot.patients.push({
      id: patientIds.get(patient.id) ?? "",
      displayName: patient.name,
      sex: patient.sex,
      birthDate: patient.birthDate,
      ageYears: ageOn(patient.birthDate, targetDate ?? patient.birthDate),
      weightKg: patient.weightKg,
      clinicalHistory: patient.clinicalHistory,
    });
  }
  for (const [seriesInstanceUid, map] of Object.entries(
    input.series_level_maps,
  )) {
    if (
      !studies
        .get(map.studyInstanceUid)
        ?.series.some(
          (series) => series.seriesInstanceUid === seriesInstanceUid,
        )
    ) {
      problems.push(
        `level map ${seriesInstanceUid}: not a series of study ${map.studyInstanceUid}`,
      );
      continue;
    }
    const { labels, missing } = convertLevelMap(
      map.instances,
      readGeometry(map.studyInstanceUid, seriesInstanceUid),
    );
    if (missing.length)
      problems.push(
        `level map ${seriesInstanceUid}: ${missing.length} labelled instances have no geometry`,
      );
    if (labels.length)
      snapshot.seriesLevelMaps.push({
        id: phantomUuid(`snapshot:levels:${seriesInstanceUid}`),
        studyInstanceUid: map.studyInstanceUid,
        seriesInstanceUid,
        labels,
      });
  }
  if (problems.length) throw new SnapshotError(problems);
  return snapshot;
};

/**
 * Version label of a snapshot file: its SHA-256, shortened.
 *
 * @param bytes - The file content.
 * @returns `snapshot-<12 hex>`.
 */
export const snapshotVersion = (bytes: Uint8Array): string =>
  `snapshot-${createHash("sha256").update(bytes).digest("hex").slice(0, 12)}`;
