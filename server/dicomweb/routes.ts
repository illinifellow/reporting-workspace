/**
 * `GET /dicom-web/*` (rewritten to `/api/dicom-web/*`): static DICOMweb from storage, after the
 * session check.
 *
 * The viewer reads `studies?StudyInstanceUID=<uid>` (study search, answered from the database),
 * `studies/<uid>/series` (series list), `studies/<uid>/series/<uid>/metadata` (instance metadata,
 * DICOM JSON) and `studies/<uid>/series/<uid>/instances/<uid>/frames/<n>` (pixel data). Files are
 * immutable, so their responses are cacheable by the browser, privately; the study search is not.
 */
import { eq, inArray } from "drizzle-orm";
import { z } from "zod";
import { ERROR_CODES } from "@/modules/error/codes";
import type { Database } from "@/server/db";
import { patients, studies } from "@/server/db/schema";
import { ApiError } from "@/server/http/errors";
import { createEndpoint, defineRoute } from "@/server/http/route";
import { errorResponse, SESSION_ERRORS } from "@/server/http/schemas";
import {
  DICOMWEB_STORAGE_PREFIX,
  getStorage,
  isSafeStorageKey,
} from "@/server/storage";
import { SERVER_CONFIG } from "@/server/config";

/**
 * Path shapes served, with their media types and storage key suffixes. The series list is stored as
 * `series/index.json`, because `series` is also the folder of each series' files.
 */
const DICOMWEB_PATHS: {
  pattern: RegExp;
  contentType: string;
  keySuffix: string;
}[] = [
  {
    pattern: /^studies\/[\d.]+\/series$/,
    contentType: "application/dicom+json",
    keySuffix: "/index.json",
  },
  {
    pattern: /^studies\/[\d.]+\/series\/[\d.]+\/metadata$/,
    contentType: "application/dicom+json",
    keySuffix: "",
  },
  {
    pattern:
      /^studies\/[\d.]+\/series\/[\d.]+\/instances\/[\d.]+\/frames\/\d+$/,
    contentType: "application/octet-stream",
    keySuffix: "",
  },
];

/**
 * Storage key and media type of a DICOMweb path.
 *
 * @param relativePath - Path below `/dicom-web/`.
 * @returns `{ key, contentType }`, or `null` for a path outside the served shapes.
 */
export const resolveDicomwebPath = (
  relativePath: string,
): { key: string; contentType: string } | null => {
  const shape = DICOMWEB_PATHS.find(({ pattern }) =>
    pattern.test(relativePath),
  );
  return shape
    ? {
        key: `${DICOMWEB_STORAGE_PREFIX}/${relativePath}${shape.keySuffix}`,
        contentType: shape.contentType,
      }
    : null;
};

/** Path of the study search below `/dicom-web/`. */
const STUDY_SEARCH_PATH = "studies";

/** Most StudyInstanceUIDs one study search may name (`dicomweb.studySearchMaxUids`). */
const STUDY_SEARCH_MAX_UIDS = SERVER_CONFIG.dicomweb.studySearchMaxUids;

/**
 * Query of a DICOMweb request: the QIDO study search parameters OHIF sends (`StudyInstanceUID`, a
 * `\`- or comma-separated list; `00100020`, the patient whose other studies the study browser
 * lists; plus paging and include fields it always adds). File paths take none of them.
 */
const DICOMWEB_QUERY_SCHEMA = z
  .object({
    StudyInstanceUID: z
      .string()
      .max(STUDY_SEARCH_MAX_UIDS * 65)
      .regex(/^[\d.]+([\\,][\d.]+)*$/)
      .optional(),
    "00100020": z.string().max(64).optional(),
    limit: z
      .string()
      .regex(/^\d{1,4}$/)
      .optional(),
    offset: z
      .string()
      .regex(/^\d{1,6}$/)
      .optional(),
    fuzzymatching: z.enum(["true", "false"]).optional(),
    includefield: z.string().max(512).optional(),
  })
  .strict();

/** A DICOM JSON attribute (PS3.18 F.2). */
type DicomJsonAttribute = { vr: string; Value?: unknown[] };

/** A study as the search reads it. */
export interface StudySearchRow {
  studyInstanceUid: string;
  studyDate: string;
  accession: string;
  description: string;
  modality: string;
  seriesCount: number;
  instanceCount: number;
  patientName: string;
  patientId: string;
}

/**
 * Splits the `StudyInstanceUID` search value.
 *
 * @param value - `uid`, `uid\uid` or `uid,uid`; absent for a search with no UID.
 * @returns Distinct UIDs, at most {@link STUDY_SEARCH_MAX_UIDS}; empty when absent.
 */
export const parseStudyUids = (value: string | undefined): string[] =>
  value
    ? [...new Set(value.split(/[\\,]/).filter(Boolean))].slice(
        0,
        STUDY_SEARCH_MAX_UIDS,
      )
    : [];

/**
 * A study row as a QIDO-RS study result in DICOM JSON.
 *
 * @param row - The study with its patient.
 * @returns Attributes keyed by tag: StudyInstanceUID, StudyDate (`YYYYMMDD`), AccessionNumber,
 *   StudyDescription, ModalitiesInStudy, PatientName, PatientID and the series and instance counts.
 */
export const toQidoStudy = (
  row: StudySearchRow,
): Record<string, DicomJsonAttribute> => ({
  "0020000D": { vr: "UI", Value: [row.studyInstanceUid] },
  "00080020": { vr: "DA", Value: [row.studyDate.replaceAll("-", "")] },
  "00080050": { vr: "SH", Value: [row.accession] },
  "00081030": { vr: "LO", Value: [row.description] },
  "00080061": { vr: "CS", Value: [row.modality] },
  "00100010": { vr: "PN", Value: [{ Alphabetic: row.patientName }] },
  "00100020": { vr: "LO", Value: [row.patientId] },
  "00201206": { vr: "IS", Value: [row.seriesCount] },
  "00201208": { vr: "IS", Value: [row.instanceCount] },
});

/** What a study search names: StudyInstanceUIDs, or the patient whose studies are listed. */
export interface StudySearch {
  studyUids: readonly string[];
  /** The patient id (`00100020`, the id this search answers as PatientID). */
  patientId?: string;
}

/** A patient id as the search answers it (a UUID). */
const PATIENT_ID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Answers a study search from the database.
 *
 * @param database - Database.
 * @param search - The UIDs searched, or the patient (OHIF's study browser lists a patient's other
 *   studies). A search naming neither (a study list) finds nothing, since the workspace opens
 *   studies by case, never by browsing; a patient id that is not a UUID finds nothing.
 * @returns QIDO study results: the known studies among the UIDs in the order asked, or every study
 *   of the patient, newest first.
 */
export const searchStudies = async (
  database: Database,
  { studyUids, patientId }: StudySearch,
): Promise<Record<string, DicomJsonAttribute>[]> => {
  const byPatient = Boolean(patientId && PATIENT_ID_PATTERN.test(patientId));
  if (!studyUids.length && !byPatient) return [];
  const rows = await database
    .select({
      studyInstanceUid: studies.studyInstanceUid,
      studyDate: studies.studyDate,
      accession: studies.accession,
      description: studies.description,
      modality: studies.modality,
      seriesCount: studies.seriesCount,
      instanceCount: studies.instanceCount,
      patientName: patients.displayName,
      patientId: patients.id,
    })
    .from(studies)
    .innerJoin(patients, eq(patients.id, studies.patientId))
    .where(
      studyUids.length
        ? inArray(studies.studyInstanceUid, [...studyUids])
        : eq(studies.patientId, patientId as string),
    );
  if (!studyUids.length)
    return rows
      .sort((a, b) => b.studyDate.localeCompare(a.studyDate))
      .map(toQidoStudy);
  const byUid = new Map(rows.map((row) => [row.studyInstanceUid, row]));
  return studyUids.flatMap((uid) => {
    const row = byUid.get(uid);
    return row ? [toQidoStudy(row)] : [];
  });
};

/** `GET /dicom-web/{path*}`. */
export const dicomwebRoute = defineRoute({
  id: "dicomweb.get",
  method: "GET",
  path: "/api/dicom-web/{path*}",
  summary:
    "DICOMweb: a study search (`studies?StudyInstanceUID=`), or a static file (series list, series metadata or a frame) streamed from storage.",
  tags: ["dicomweb"],
  access: { kind: "session", capability: "cases.read" },
  rateLimit: { routeClass: "dicom", by: "user" },
  params: z
    .object({ path: z.array(z.string().min(1).max(128)).min(1).max(12) })
    .strict(),
  query: DICOMWEB_QUERY_SCHEMA,
  responses: {
    200: {
      description: "The study search result or the file.",
      contentType: "application/dicom+json",
    },
    404: errorResponse("No such file (NOT_FOUND)."),
    ...SESSION_ERRORS,
  },
  handler: async ({ params, query, database }) => {
    const relativePath = params.path.join("/");
    if (relativePath === STUDY_SEARCH_PATH)
      return {
        status: 200,
        stream: JSON.stringify(
          await searchStudies(database, {
            studyUids: parseStudyUids(query.StudyInstanceUID),
            patientId: query["00100020"],
          }),
        ),
        headers: {
          "Content-Type": "application/dicom+json",
          "Cache-Control": "private, no-store",
        },
      };
    const resolved = resolveDicomwebPath(relativePath);
    if (!resolved || !isSafeStorageKey(resolved.key))
      throw new ApiError(404, ERROR_CODES.NOT_FOUND, "Not a DICOMweb path");
    const { key, contentType } = resolved;
    const stored = await getStorage().get(key);
    if (!stored)
      throw new ApiError(404, ERROR_CODES.NOT_FOUND, "No such DICOMweb file");
    return {
      status: 200,
      stream: stored.body,
      headers: {
        "Content-Type": contentType,
        "Cache-Control": "private, max-age=31536000, immutable",
        ...(stored.contentLength === null
          ? {}
          : { "Content-Length": String(stored.contentLength) }),
      },
    };
  },
});

/** Endpoint of `pages/api/dicom-web/[...path].ts`. */
export const dicomwebEndpoint = createEndpoint([dicomwebRoute]);
