/**
 * Case and report routes:
 * - `GET /api/cases` — one worklist page by keyset cursor, filtered by statuses and search, sorted,
 *   with per-status totals;
 * - `GET /api/cases/{id}` — case, patient, target, priors, latest report, history, key image URLs;
 * - `GET /api/cases/{id}/report/versions` — version metadata, newest first, by cursor;
 * - `POST /api/cases/{id}/report/versions` — new version from `baseSeq` (201 / 409 / 423);
 * - `GET /api/cases/{id}/report/versions/{seq}` — one version with its document;
 * - `POST /api/cases/{id}/report/sign` — sign the latest version, start the hold;
 * - `POST /api/cases/{id}/report/reopen` — back to draft before the hold ends.
 * Rules live in `server/cases/service.ts`; this file holds the contract.
 */
import { z } from "zod";
import {
  appendVersion,
  getCaseDetail,
  getVersion,
  listVersions,
  reopenReport,
  signReport,
} from "@/server/cases/service";
import { CASE_SORT_KEYS, listCases } from "@/server/cases/worklist";
import { SERVER_CONFIG } from "@/server/config";
import { createEndpoint, defineRoute } from "@/server/http/route";
import {
  errorResponse,
  SESSION_ERRORS,
  TIMESTAMP_SCHEMA,
  CASE_ID_SCHEMA,
  UUID_SCHEMA,
  ZONE_SCHEMA,
} from "@/server/http/schemas";

/** Case statuses. */
const CASE_STATUS_SCHEMA = z.enum(["unread", "draft", "on_hold", "signed"]);

/** Version kinds. */
const VERSION_KIND_SCHEMA = z.enum([
  "prefill",
  "edit",
  "restore",
  "conflict",
  "conclusion",
  "signed",
  "reopened",
]);

/** Path params of case routes. */
const CASE_PARAMS_SCHEMA = z.object({ id: CASE_ID_SCHEMA }).strict();

/** A dataset epoch carried by writes. */
const EPOCH_SCHEMA = z.number().int().min(1).max(2_147_483_647);

/** A version number. */
const SEQ_SCHEMA = z.number().int().min(0).max(2_147_483_647);

/** Version stats. */
const STATS_SCHEMA = z
  .object({
    words: z.number().int(),
    charsDelta: z.number().int(),
    charsAdded: z.number().int().optional(),
    charsRemoved: z.number().int().optional(),
    wordsAdded: z.number().int().optional(),
    wordsRemoved: z.number().int().optional(),
    excerpt: z.string().optional(),
    keyImagesAdded: z.number().int(),
    keyImagesRemoved: z.number().int(),
  })
  .strict();

/** Version metadata (history entries). */
const VERSION_META_SCHEMA = z
  .object({
    seq: SEQ_SCHEMA,
    kind: VERSION_KIND_SCHEMA,
    createdAt: TIMESTAMP_SCHEMA,
    authorId: UUID_SCHEMA.nullable(),
    stats: STATS_SCHEMA,
  })
  .strict();

/** A version with its ProseMirror document. */
const VERSION_SCHEMA = VERSION_META_SCHEMA.extend({
  document: z.record(z.string(), z.unknown()),
});

/** A study. */
const STUDY_SCHEMA = z
  .object({
    id: UUID_SCHEMA,
    studyInstanceUid: z.string(),
    patientId: UUID_SCHEMA,
    accession: z.string(),
    studyDate: z.iso.date(),
    region: z.enum(["cervical", "lumbar"]),
    modality: z.string(),
    description: z.string(),
    seriesCount: z.number().int(),
    instanceCount: z.number().int(),
  })
  .strict();

/** Case state after a write. */
const CASE_STATE_SCHEMA = z
  .object({
    status: CASE_STATUS_SCHEMA,
    signedAt: TIMESTAMP_SCHEMA.nullable().optional(),
    holdUntil: TIMESTAMP_SCHEMA.nullable().optional(),
    seq: SEQ_SCHEMA.optional(),
  })
  .strict();

/** Errors of case reads. */
const CASE_READ_ERRORS = {
  404: errorResponse("Unknown case or version (NOT_FOUND)."),
  422: errorResponse(
    "Params or query do not match the schema (VALIDATION_FAILED).",
  ),
  ...SESSION_ERRORS,
  403: errorResponse(
    "Another user's case (CASE_FORBIDDEN), the role lacks the capability (FORBIDDEN_ROLE) or a foreign Origin.",
  ),
};

/** Errors of report writes. */
const REPORT_WRITE_ERRORS = {
  ...CASE_READ_ERRORS,
  409: errorResponse(
    "baseSeq behind the latest (REPORT_VERSION_CONFLICT, with `latest`), stale dataset (DATASET_EPOCH_STALE, with `datasetEpoch`), hold ended (HOLD_EXPIRED), wrong status (INVALID_CASE_STATUS) or a reused Idempotency-Key.",
  ),
  413: errorResponse("Body above the route limit (PAYLOAD_TOO_LARGE)."),
  415: errorResponse("Body is not application/json (UNSUPPORTED_MEDIA_TYPE)."),
  422: errorResponse(
    "Schema (VALIDATION_FAILED), document (INVALID_DOCUMENT), non-Latin text (NON_LATIN_TEXT), unknown key image (UNKNOWN_KEY_IMAGE) or JSON too deep (PAYLOAD_TOO_COMPLEX).",
  ),
  423: errorResponse("Report on hold or signed (REPORT_LOCKED)."),
};

/** Case count per status. */
const STATUS_TOTALS_SCHEMA = z
  .object({
    unread: z.number().int(),
    draft: z.number().int(),
    on_hold: z.number().int(),
    signed: z.number().int(),
  })
  .strict();

/** Paging settings of the worklist. */
const WORKLIST_PAGING = SERVER_CONFIG.worklist;

/** `GET /api/cases`. */
export const listCasesRoute = defineRoute({
  id: "cases.list",
  method: "GET",
  path: "/api/cases",
  summary:
    "Worklist: one page of the user's cases, filtered by statuses and search, sorted; the next page starts at `cursor` (the previous page's `nextCursor`). Totals per status come with every page.",
  tags: ["cases"],
  access: { kind: "session", capability: "cases.read" },
  rateLimit: { routeClass: "read", by: "user" },
  query: z
    .object({
      /** One status, or the parameter repeated for several; every status when absent. */
      status: z
        .union([CASE_STATUS_SCHEMA, z.array(CASE_STATUS_SCHEMA).max(4)])
        .optional(),
      /** Every word must appear in the patient name or the accession. */
      q: z.string().max(WORKLIST_PAGING.searchMaxLength).optional(),
      sort: z.enum(CASE_SORT_KEYS).default("updatedAt"),
      order: z.enum(["asc", "desc"]).default("desc"),
      /** Opaque keyset cursor from the previous page of the same sort. */
      cursor: z.string().min(1).max(1024).optional(),
      limit: z.coerce
        .number()
        .int()
        .min(1)
        .max(WORKLIST_PAGING.maxPageSize)
        .default(WORKLIST_PAGING.pageSize),
    })
    .strict(),
  responses: {
    200: {
      description:
        "A page of cases, the next page's cursor (`null` on the last page), per-status totals of the cases matching the search and of all the user's cases, and the dataset epoch.",
      schema: z
        .object({
          cases: z.array(
            z
              .object({
                id: CASE_ID_SCHEMA,
                status: CASE_STATUS_SCHEMA,
                holdUntil: TIMESTAMP_SCHEMA.nullable(),
                signedAt: TIMESTAMP_SCHEMA.nullable(),
                updatedAt: TIMESTAMP_SCHEMA,
                latestSeq: SEQ_SCHEMA,
                patientName: z.string(),
                sex: z.string(),
                ageYears: z.number().int(),
                accession: z.string(),
                studyDate: z.iso.date(),
                region: z.enum(["cervical", "lumbar"]),
                description: z.string(),
                /** When the case arrived in the reader's list. */
                receivedAt: TIMESTAMP_SCHEMA,
                priorsCount: z.number().int(),
                /** Date of the latest prior study; `null` without priors. */
                lastPriorDate: z.iso.date().nullable(),
                /** Key images in the report's latest version. */
                keyImagesCount: z.number().int(),
              })
              .strict(),
          ),
          nextCursor: z.string().nullable(),
          totals: STATUS_TOTALS_SCHEMA,
          unfilteredTotals: STATUS_TOTALS_SCHEMA,
          datasetEpoch: EPOCH_SCHEMA,
        })
        .strict(),
    },
    422: errorResponse(
      "Query does not match the schema, or the cursor belongs to another sort (VALIDATION_FAILED).",
    ),
    ...SESSION_ERRORS,
  },
  handler: async ({ query, session, database, now }) => ({
    status: 200,
    body: await listCases(
      database,
      session.userId,
      {
        statuses:
          query.status === undefined ? undefined : [query.status].flat(),
        search: query.q,
        sort: query.sort,
        order: query.order,
        cursor: query.cursor,
        limit: query.limit,
      },
      now,
    ),
  }),
});

/** `GET /api/cases/{id}`. */
export const getCaseRoute = defineRoute({
  id: "cases.get",
  method: "GET",
  path: "/api/cases/{id}",
  summary:
    "One case: patient, target, priors, latest report version, history, key image URLs.",
  tags: ["cases"],
  access: { kind: "session", capability: "cases.read" },
  rateLimit: { routeClass: "read", by: "user" },
  params: CASE_PARAMS_SCHEMA,
  responses: {
    200: {
      description: "The case.",
      schema: z
        .object({
          case: z
            .object({
              id: CASE_ID_SCHEMA,
              status: CASE_STATUS_SCHEMA,
              latestSeq: SEQ_SCHEMA,
              holdUntil: TIMESTAMP_SCHEMA.nullable(),
              signedAt: TIMESTAMP_SCHEMA.nullable(),
              updatedAt: TIMESTAMP_SCHEMA,
            })
            .strict(),
          patient: z
            .object({
              id: UUID_SCHEMA,
              displayName: z.string(),
              sex: z.string(),
              birthDate: z.iso.date(),
              ageYears: z.number().int(),
              weightKg: z.number(),
              clinicalHistory: z.string(),
            })
            .strict(),
          target: STUDY_SCHEMA,
          priors: z.array(STUDY_SCHEMA),
          report: VERSION_SCHEMA.nullable(),
          history: z.array(VERSION_META_SCHEMA),
          keyImageUrls: z.record(UUID_SCHEMA, z.string()),
          datasetEpoch: EPOCH_SCHEMA,
        })
        .strict(),
    },
    ...CASE_READ_ERRORS,
  },
  handler: async ({ params, session, database, now }) => ({
    status: 200,
    body: await getCaseDetail(database, params.id, session.userId, now),
  }),
});

/** `GET /api/cases/{id}/report/versions`. */
export const listVersionsRoute = defineRoute({
  id: "reportVersions.list",
  method: "GET",
  path: "/api/cases/{id}/report/versions",
  summary:
    "Report version metadata, newest first; the next page starts at `cursor` (the previous page's `nextCursor`, an exclusive seq).",
  tags: ["report"],
  access: { kind: "session", capability: "cases.read" },
  rateLimit: { routeClass: "read", by: "user" },
  params: CASE_PARAMS_SCHEMA,
  query: z
    .object({
      cursor: z.coerce.number().int().min(1).max(2_147_483_647).optional(),
      limit: z.coerce
        .number()
        .int()
        .min(1)
        .max(SERVER_CONFIG.reportVersions.maxPageSize)
        .default(SERVER_CONFIG.reportVersions.pageSize),
    })
    .strict(),
  responses: {
    200: {
      description: "A page of versions.",
      schema: z
        .object({
          versions: z.array(VERSION_META_SCHEMA),
          nextCursor: SEQ_SCHEMA.nullable(),
        })
        .strict(),
    },
    ...CASE_READ_ERRORS,
  },
  handler: async ({ params, query, session, database }) => ({
    status: 200,
    body: await listVersions(database, params.id, session.userId, {
      before: query.cursor,
      limit: query.limit,
    }),
  }),
});

/** `POST /api/cases/{id}/report/versions`. */
export const appendVersionRoute = defineRoute({
  id: "reportVersions.create",
  method: "POST",
  path: "/api/cases/{id}/report/versions",
  summary:
    "Save a new report version from `baseSeq`; a stale base answers 409 with the latest.",
  tags: ["report"],
  access: { kind: "session", capability: "cases.write" },
  rateLimit: { routeClass: "autosave", by: "userAndParam", param: "id" },
  idempotent: true,
  params: CASE_PARAMS_SCHEMA,
  body: z
    .object({
      baseSeq: SEQ_SCHEMA,
      epoch: EPOCH_SCHEMA,
      kind: z.enum(["edit", "restore", "conflict"]).default("edit"),
      document: z.record(z.string(), z.unknown()),
    })
    .strict(),
  responses: {
    201: {
      description: "Version saved.",
      schema: z
        .object({ version: VERSION_META_SCHEMA, status: CASE_STATUS_SCHEMA })
        .strict(),
    },
    ...REPORT_WRITE_ERRORS,
  },
  handler: async ({ params, body, session, database, now }) => ({
    status: 201,
    body: await appendVersion(
      database,
      { caseId: params.id, userId: session.userId, ...body },
      now,
    ),
  }),
});

/** `GET /api/cases/{id}/report/versions/{seq}`. */
export const getVersionRoute = defineRoute({
  id: "reportVersions.get",
  method: "GET",
  path: "/api/cases/{id}/report/versions/{seq}",
  summary: "One report version with its document.",
  tags: ["report"],
  access: { kind: "session", capability: "cases.read" },
  rateLimit: { routeClass: "read", by: "user" },
  params: z
    .object({
      id: CASE_ID_SCHEMA,
      seq: z.coerce.number().int().min(1).max(2_147_483_647),
    })
    .strict(),
  responses: {
    200: {
      description:
        "The version, with `keyImageUrls` for every key image its document references.",
      schema: VERSION_SCHEMA.extend({
        keyImageUrls: z.record(UUID_SCHEMA, z.string()),
      }).strict(),
    },
    ...CASE_READ_ERRORS,
  },
  handler: async ({ params, session, database }) => ({
    status: 200,
    body: await getVersion(database, params.id, session.userId, params.seq),
  }),
});

/** `POST /api/cases/{id}/report/sign`. */
export const signRoute = defineRoute({
  id: "report.sign",
  method: "POST",
  path: "/api/cases/{id}/report/sign",
  summary:
    "Sign the latest version: the report goes on hold and can be reopened until `holdUntil`.",
  tags: ["report"],
  access: { kind: "session", capability: "report.sign" },
  rateLimit: { routeClass: "write", by: "user" },
  idempotent: true,
  params: CASE_PARAMS_SCHEMA,
  body: z
    .object({
      seq: SEQ_SCHEMA,
      epoch: EPOCH_SCHEMA,
      /** SHA-256 (hex) of the document the radiologist signed; a mismatch answers 409. */
      documentHash: z
        .string()
        .regex(/^[0-9a-f]{64}$/)
        .optional(),
      /**
       * What the client knows about the read: open laterality remarks, applied AI suggestions and
       * the prior studies a viewer showed.
       */
      signals: z
        .object({
          lateralityFlags: z.number().int().min(0).max(1000),
          aiSuggestionsAccepted: z.number().int().min(0).max(1000),
          priorsViewed: z.number().int().min(0).max(1000).default(0),
        })
        .strict()
        .optional(),
      /** The signer's IANA zone at this moment; stored as the reader's zone. */
      clientTimezone: ZONE_SCHEMA.optional(),
    })
    .strict(),
  responses: {
    200: { description: "Signed and on hold.", schema: CASE_STATE_SCHEMA },
    ...REPORT_WRITE_ERRORS,
    409: errorResponse(
      "seq behind the latest (REPORT_VERSION_CONFLICT), documentHash differs from the latest version (SIGN_HASH_MISMATCH, with `latest`), stale dataset (DATASET_EPOCH_STALE) or a reused Idempotency-Key.",
    ),
    422: errorResponse(
      "Schema (VALIDATION_FAILED) or a failed sign check (REPORT_VALIDATION_FAILED; each issue's code names the rule, its path the section heading).",
    ),
  },
  handler: async ({ params, body, session, database, now }) => ({
    status: 200,
    body: await signReport(
      database,
      { caseId: params.id, userId: session.userId, ...body },
      now,
    ),
  }),
});

/** `POST /api/cases/{id}/report/reopen`. */
export const reopenRoute = defineRoute({
  id: "report.reopen",
  method: "POST",
  path: "/api/cases/{id}/report/reopen",
  summary:
    "Reopen a report on hold; after `holdUntil` the answer is 409 HOLD_EXPIRED.",
  tags: ["report"],
  access: { kind: "session", capability: "report.sign" },
  rateLimit: { routeClass: "write", by: "user" },
  idempotent: true,
  params: CASE_PARAMS_SCHEMA,
  body: z
    .object({
      epoch: EPOCH_SCHEMA,
      /** The reader's IANA zone at this moment; stored as the reader's zone. */
      clientTimezone: ZONE_SCHEMA.optional(),
    })
    .strict(),
  responses: {
    200: { description: "Back to draft.", schema: CASE_STATE_SCHEMA },
    ...REPORT_WRITE_ERRORS,
  },
  handler: async ({ params, body, session, database, now }) => ({
    status: 200,
    body: await reopenReport(
      database,
      { caseId: params.id, userId: session.userId, ...body },
      now,
    ),
  }),
});

/** Endpoint of `pages/api/cases/index.ts`. */
export const casesEndpoint = createEndpoint([listCasesRoute]);

/** Endpoint of `pages/api/cases/[id]/index.ts`. */
export const caseEndpoint = createEndpoint([getCaseRoute]);

/** Endpoint of `pages/api/cases/[id]/report/versions/index.ts`. */
export const versionsEndpoint = createEndpoint([
  listVersionsRoute,
  appendVersionRoute,
]);

/** Endpoint of `pages/api/cases/[id]/report/versions/[seq].ts`. */
export const versionEndpoint = createEndpoint([getVersionRoute]);

/** Endpoint of `pages/api/cases/[id]/report/sign.ts`. */
export const signEndpoint = createEndpoint([signRoute]);

/** Endpoint of `pages/api/cases/[id]/report/reopen.ts`. */
export const reopenEndpoint = createEndpoint([reopenRoute]);
