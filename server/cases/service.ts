/**
 * Cases and their reports: reads, versions and the stored status transitions.
 *
 * The report is not a field of the case: every save appends a row to `report_versions` with
 * `seq = baseSeq + 1`, in the same transaction that moves `cases.latest_seq` and `cases.status`.
 * Status transitions are stored, never derived:
 * - unread → draft: the first version of any kind but `prefill`;
 * - draft (or unread) → on_hold: sign, with `signed_at`, `hold_until = now + report.holdSeconds` and
 *   the signed version's HMAC signature (`server/signatures`);
 * - on_hold → draft: reopen before `hold_until`: the signed version stays in history and a
 *   `reopened` version with the same document follows it, so the history shows the reopen;
 * - on_hold → signed: `hold_until` passed. There is no background job: every read or write first runs
 *   one indexed UPDATE that finalizes expired holds, so an expired hold is signed everywhere.
 * Writes refuse a case on hold or signed (423), a stale `baseSeq` (409 with the latest version) and a
 * stale dataset epoch (409). Two tabs saving from the same version cannot both win: the case row is
 * locked for the transaction and `(case_id, seq)` is unique.
 */
import { and, asc, desc, eq, lt, lte } from "drizzle-orm";
import { ERROR_CODES } from "@/modules/error/codes";
import { SERVER_CONFIG } from "@/server/config";
import { isUniqueViolation, type Database } from "@/server/db";
import {
  casePriors,
  cases,
  keyImages,
  patients,
  reportVersions,
  studies,
  users,
} from "@/server/db/schema";
import { assertEpoch, readDatasetEpoch } from "@/server/epoch";
import { ApiError } from "@/server/http/errors";
import {
  checkDocument,
  collectKeyImageIds,
  versionStats,
  type VersionStats,
} from "@/server/report/document";
import { signVersion } from "@/server/signatures/service";
import {
  countRefusedSign,
  forgetCaseRead,
  recordCaseRead,
  type ReadSignals,
} from "@/server/stats/facts";
import { runSignChecks, type SignCheckNode } from "@/modules/signcheck";
import { caseGuard } from "@/modules/guard";

/** Case status. */
export type CaseStatus = (typeof cases.$inferSelect)["status"];

/** Report version kinds a client may append through the versions route. */
export type ClientVersionKind = "edit" | "restore" | "conflict";

/** Columns of a version's metadata. */
const VERSION_META_COLUMNS = {
  seq: reportVersions.seq,
  kind: reportVersions.kind,
  createdAt: reportVersions.createdAt,
  authorId: reportVersions.authorId,
  stats: reportVersions.stats,
};

/**
 * Finalizes expired holds: on_hold with `hold_until <= now` becomes signed.
 *
 * @param database - Database or transaction.
 * @param now - Current time.
 * @param caseId - Limit to one case, or all cases when omitted.
 */
export const finalizeExpiredHolds = async (
  database: Database,
  now: Date,
  caseId?: string,
): Promise<void> => {
  const expired = and(eq(cases.status, "on_hold"), lte(cases.holdUntil, now));
  await database
    .update(cases)
    .set({ status: "signed", updatedAt: now })
    .where(caseId ? and(expired, eq(cases.id, caseId)) : expired);
};

/**
 * Loads a case the user may access, optionally locking it.
 *
 * @param database - Database or transaction.
 * @param caseId - Case.
 * @param userId - Session user.
 * @param lock - Lock the row for the transaction.
 * @returns The case row.
 * @throws ApiError 404 NOT_FOUND (unknown or historical), 403 CASE_FORBIDDEN (another assignee).
 */
export const loadOwnedCase = async (
  database: Database,
  caseId: string,
  userId: string,
  lock = false,
) => {
  const query = database.select().from(cases).where(eq(cases.id, caseId));
  const [row] = lock ? await query.for("update") : await query;
  if (!row || row.isHistorical)
    throw new ApiError(404, ERROR_CODES.NOT_FOUND, "Unknown case");
  if (row.assigneeId !== userId)
    throw new ApiError(
      403,
      ERROR_CODES.CASE_FORBIDDEN,
      "Case assigned to another user",
    );
  return row;
};

/**
 * Reads one version with its document.
 *
 * @param database - Database or transaction.
 * @param caseId - Case.
 * @param seq - Version number.
 * @returns The version, or `undefined`.
 */
const readVersion = async (database: Database, caseId: string, seq: number) => {
  const [row] = await database
    .select({ ...VERSION_META_COLUMNS, document: reportVersions.document })
    .from(reportVersions)
    .where(and(eq(reportVersions.caseId, caseId), eq(reportVersions.seq, seq)));
  return row;
};

/**
 * One case with everything the workstation opens: patient, target, priors, latest report, history,
 * key image URLs and the dataset epoch.
 *
 * @param database - Database.
 * @param caseId - Case.
 * @param userId - Session user.
 * @param now - Current time.
 * @returns The case detail.
 * @throws ApiError 404 / 403 as {@link loadOwnedCase}.
 */
export const getCaseDetail = async (
  database: Database,
  caseId: string,
  userId: string,
  now: Date,
) => {
  await finalizeExpiredHolds(database, now, caseId);
  const row = await loadOwnedCase(database, caseId, userId);
  const [target] = await database
    .select()
    .from(studies)
    .where(eq(studies.id, row.targetStudyId));
  const [patient] = await database
    .select()
    .from(patients)
    .where(eq(patients.id, target.patientId));
  const priors = await database
    .select({ study: studies, position: casePriors.position })
    .from(casePriors)
    .innerJoin(studies, eq(studies.id, casePriors.studyId))
    .where(eq(casePriors.caseId, caseId))
    .orderBy(asc(casePriors.position));
  const history = await database
    .select(VERSION_META_COLUMNS)
    .from(reportVersions)
    .where(eq(reportVersions.caseId, caseId))
    .orderBy(asc(reportVersions.seq));
  const report = await readVersion(database, caseId, row.latestSeq);
  const images = await database
    .select({ id: keyImages.id })
    .from(keyImages)
    .where(eq(keyImages.caseId, caseId));
  return {
    case: {
      id: row.id,
      status: row.status,
      latestSeq: row.latestSeq,
      holdUntil: row.holdUntil,
      signedAt: row.signedAt,
      updatedAt: row.updatedAt,
    },
    patient,
    target,
    priors: priors.map((prior) => prior.study),
    report: report ?? null,
    history,
    keyImageUrls: Object.fromEntries(
      images.map(({ id }) => [id, `/api/key-images/${id}`]),
    ),
    datasetEpoch: await readDatasetEpoch(database),
  };
};

/**
 * A page of version metadata, newest first.
 *
 * @param database - Database.
 * @param caseId - Case.
 * @param userId - Session user.
 * @param page - `before` (exclusive seq cursor) and `limit`.
 * @returns Versions and `nextCursor`, the `before` of the next page (`null` at the end).
 */
export const listVersions = async (
  database: Database,
  caseId: string,
  userId: string,
  page: { before?: number; limit: number },
) => {
  await loadOwnedCase(database, caseId, userId);
  const rows = await database
    .select(VERSION_META_COLUMNS)
    .from(reportVersions)
    .where(
      and(
        eq(reportVersions.caseId, caseId),
        page.before === undefined
          ? undefined
          : lt(reportVersions.seq, page.before),
      ),
    )
    .orderBy(desc(reportVersions.seq))
    .limit(page.limit + 1);
  const versions = rows.slice(0, page.limit);
  return {
    versions,
    nextCursor:
      rows.length > page.limit ? versions[versions.length - 1].seq : null,
  };
};

/**
 * One version with its document.
 *
 * @param database - Database.
 * @param caseId - Case.
 * @param userId - Session user.
 * @param seq - Version number.
 * @returns The version with `keyImageUrls`, the URL of every key image its document references.
 * @throws ApiError 404 NOT_FOUND for an unknown seq.
 */
export const getVersion = async (
  database: Database,
  caseId: string,
  userId: string,
  seq: number,
) => {
  await loadOwnedCase(database, caseId, userId);
  const version = await readVersion(database, caseId, seq);
  if (!version)
    throw new ApiError(404, ERROR_CODES.NOT_FOUND, "Unknown report version");
  return {
    ...version,
    keyImageUrls: Object.fromEntries(
      collectKeyImageIds(version.document).map((id) => [
        id,
        `/api/key-images/${id}`,
      ]),
    ),
  };
};

/**
 * Refuses a write to a locked report and a stale base, inside the transaction.
 *
 * @param database - Transaction.
 * @param row - Locked case row.
 * @param baseSeq - Version the client edited from.
 * @throws ApiError 423 REPORT_LOCKED, or 409 REPORT_VERSION_CONFLICT with the latest version.
 */
const assertWritable = async (
  database: Database,
  row: typeof cases.$inferSelect,
  baseSeq: number,
): Promise<void> => {
  if (!caseGuard("report.edit", { status: row.status }))
    throw new ApiError(
      423,
      ERROR_CODES.REPORT_LOCKED,
      `Report is ${row.status}`,
    );
  if (baseSeq !== row.latestSeq)
    throw new ApiError(
      409,
      ERROR_CODES.REPORT_VERSION_CONFLICT,
      "baseSeq is behind the latest version",
      {
        extra: { latest: await readVersion(database, row.id, row.latestSeq) },
      },
    );
};

/**
 * Appends a report version.
 *
 * @param database - Database.
 * @param input - Case, user, `baseSeq`, dataset epoch, document and kind.
 * @param now - Current time.
 * @returns The new version's metadata and the case status after it.
 * @throws ApiError 404/403 (case), 409 (epoch, conflict), 423 (locked), 422 (document).
 */
export const appendVersion = async (
  database: Database,
  input: {
    caseId: string;
    userId: string;
    baseSeq: number;
    epoch: number;
    document: unknown;
    kind: ClientVersionKind;
  },
  now: Date,
) => {
  await finalizeExpiredHolds(database, now, input.caseId);
  try {
    return await database.transaction(async (transaction) => {
      await assertEpoch(transaction, input.epoch);
      const row = await loadOwnedCase(
        transaction,
        input.caseId,
        input.userId,
        true,
      );
      await assertWritable(transaction, row, input.baseSeq);
      const known = await transaction
        .select({ id: keyImages.id })
        .from(keyImages)
        .where(eq(keyImages.caseId, row.id));
      const checked = checkDocument(
        input.document,
        new Set(known.map(({ id }) => id)),
      );
      const [previous] = await transaction
        .select({
          plainText: reportVersions.plainText,
          document: reportVersions.document,
        })
        .from(reportVersions)
        .where(
          and(
            eq(reportVersions.caseId, row.id),
            eq(reportVersions.seq, row.latestSeq),
          ),
        );
      const seq = input.baseSeq + 1;
      const [version] = await transaction
        .insert(reportVersions)
        .values({
          caseId: row.id,
          seq,
          kind: input.kind,
          stats: versionStats(
            checked,
            previous
              ? {
                  plainText: previous.plainText,
                  keyImageIds: collectKeyImageIds(previous.document),
                }
              : null,
          ),
          document: input.document,
          plainText: checked.plainText,
          documentHash: checked.hash,
          authorId: input.userId,
          createdAt: now,
        })
        .returning(VERSION_META_COLUMNS);
      const status: CaseStatus = row.status === "unread" ? "draft" : row.status;
      await transaction
        .update(cases)
        .set({ latestSeq: seq, status, updatedAt: now })
        .where(eq(cases.id, row.id));
      return { version, status };
    });
  } catch (error) {
    if (!isUniqueViolation(error)) throw error;
    const [row] = await database
      .select()
      .from(cases)
      .where(eq(cases.id, input.caseId));
    throw new ApiError(
      409,
      ERROR_CODES.REPORT_VERSION_CONFLICT,
      "Another save took this seq",
      {
        extra: {
          latest: await readVersion(database, input.caseId, row.latestSeq),
        },
      },
    );
  }
};

/**
 * Keeps the zone a sign or reopen was sent with as the reader's zone, so the signing time in the PDF
 * and the statistics' local days follow the reader's clock at that moment.
 *
 * @param transaction - Open transaction.
 * @param userId - Reader.
 * @param zone - IANA zone from the request; absent leaves the stored zone as it is.
 */
const rememberReaderZone = async (
  transaction: Database,
  userId: string,
  zone: string | undefined,
) => {
  if (zone)
    await transaction
      .update(users)
      .set({ timezone: zone })
      .where(eq(users.id, userId));
};

/**
 * Signs the latest version: checks it, appends a `signed` version, starts the hold and writes the
 * read fact with the day's statistics roll-up, all in one transaction.
 *
 * @param database - Database.
 * @param input - Case, user, the seq being signed, the dataset epoch, optionally the SHA-256 of the
 *   document the radiologist saw (an offline sign carries it), the client's read signals and the
 *   reader's zone at signing (kept as the reader's zone).
 * @param now - Current time.
 * @returns The case status, `signedAt`, `holdUntil` and the signed version's seq.
 * @throws ApiError 409 REPORT_VERSION_CONFLICT when `seq` is not the latest, 409 SIGN_HASH_MISMATCH
 *   when the hash differs from the latest version's, 422 REPORT_VALIDATION_FAILED when a sign check
 *   fails (the refusal is counted for the statistics), 423 when already locked.
 */
export const signReport = async (
  database: Database,
  input: {
    caseId: string;
    userId: string;
    seq: number;
    epoch: number;
    documentHash?: string;
    signals?: ReadSignals;
    clientTimezone?: string;
  },
  now: Date,
) => {
  await finalizeExpiredHolds(database, now, input.caseId);
  try {
    return await database.transaction(async (transaction) => {
      await assertEpoch(transaction, input.epoch);
      const row = await loadOwnedCase(
        transaction,
        input.caseId,
        input.userId,
        true,
      );
      await assertWritable(transaction, row, input.seq);
      const [source] = await transaction
        .select()
        .from(reportVersions)
        .where(
          and(
            eq(reportVersions.caseId, row.id),
            eq(reportVersions.seq, row.latestSeq),
          ),
        );
      if (!source)
        throw new ApiError(
          409,
          ERROR_CODES.INVALID_CASE_STATUS,
          "Case has no report to sign",
        );
      if (input.documentHash && input.documentHash !== source.documentHash)
        throw new ApiError(
          409,
          ERROR_CODES.SIGN_HASH_MISMATCH,
          "The signed document differs from the latest version",
          {
            extra: {
              latest: await readVersion(transaction, row.id, row.latestSeq),
            },
          },
        );
      const issues = runSignChecks(source.document as SignCheckNode);
      if (issues.length)
        throw new ApiError(
          422,
          ERROR_CODES.REPORT_VALIDATION_FAILED,
          "The report breaks a sign check",
          {
            issues: issues.map((issue) => ({
              path:
                issue.blockIndex === null
                  ? "report.document"
                  : `report.document.content.${issue.blockIndex}`,
              code: issue.code,
            })),
          },
        );
      const seq = row.latestSeq + 1;
      const holdUntil = new Date(
        now.getTime() + SERVER_CONFIG.report.holdSeconds * 1000,
      );
      const stats = source.stats as VersionStats;
      await rememberReaderZone(transaction, input.userId, input.clientTimezone);
      await recordCaseRead(transaction, {
        caseId: row.id,
        userId: input.userId,
        signedAt: now,
        words: stats.words,
        document: source.document,
        signals: input.signals ?? {
          lateralityFlags: 0,
          aiSuggestionsAccepted: 0,
          priorsViewed: 0,
        },
      });
      const signature = await signVersion(transaction, {
        caseId: row.id,
        seq,
        document: source.document,
        userId: input.userId,
        signedAt: now,
      });
      await transaction.insert(reportVersions).values({
        caseId: row.id,
        seq,
        kind: "signed",
        signatureId: signature.id,
        signature: signature.payload,
        stats: {
          ...stats,
          charsDelta: 0,
          charsAdded: 0,
          charsRemoved: 0,
          excerpt: "",
          keyImagesAdded: 0,
          keyImagesRemoved: 0,
        },
        document: source.document,
        plainText: source.plainText,
        documentHash: source.documentHash,
        authorId: input.userId,
        createdAt: now,
      });
      await transaction
        .update(cases)
        .set({
          latestSeq: seq,
          status: "on_hold",
          signedAt: now,
          holdUntil,
          updatedAt: now,
        })
        .where(eq(cases.id, row.id));
      return { status: "on_hold" as CaseStatus, signedAt: now, holdUntil, seq };
    });
  } catch (error) {
    if (
      error instanceof ApiError &&
      error.code === ERROR_CODES.REPORT_VALIDATION_FAILED
    )
      await countRefusedSign(database, input.userId, input.caseId, now);
    throw error;
  }
};

/**
 * Reopens a report on hold: back to draft before `hold_until`, appending a `reopened` version with
 * the signed document (no words added or removed). The read fact of the reopened sign is removed
 * (the next sign writes a new one, marked as reopened during hold).
 *
 * @param database - Database.
 * @param input - Case, user, the dataset epoch and the reader's zone (kept as the reader's zone).
 * @param now - Current time.
 * @returns The case status (`draft`) and the seq of the `reopened` version (the next save's base).
 * @throws ApiError 409 HOLD_EXPIRED after the hold, 409 INVALID_CASE_STATUS when not on hold.
 */
export const reopenReport = async (
  database: Database,
  input: {
    caseId: string;
    userId: string;
    epoch: number;
    clientTimezone?: string;
  },
  now: Date,
) => {
  await finalizeExpiredHolds(database, now, input.caseId);
  return database.transaction(async (transaction) => {
    await assertEpoch(transaction, input.epoch);
    const row = await loadOwnedCase(
      transaction,
      input.caseId,
      input.userId,
      true,
    );
    if (row.status === "signed")
      throw new ApiError(
        409,
        ERROR_CODES.HOLD_EXPIRED,
        "Hold has ended; the report is signed",
      );
    if (!caseGuard("report.reopen", { status: row.status }))
      throw new ApiError(
        409,
        ERROR_CODES.INVALID_CASE_STATUS,
        `Case is ${row.status}, not on hold`,
      );
    await rememberReaderZone(transaction, input.userId, input.clientTimezone);
    const [source] = await transaction
      .select()
      .from(reportVersions)
      .where(
        and(
          eq(reportVersions.caseId, row.id),
          eq(reportVersions.seq, row.latestSeq),
        ),
      );
    const seq = source ? row.latestSeq + 1 : row.latestSeq;
    if (source)
      await transaction.insert(reportVersions).values({
        caseId: row.id,
        seq,
        kind: "reopened",
        stats: {
          ...(source.stats as VersionStats),
          charsDelta: 0,
          charsAdded: 0,
          charsRemoved: 0,
          excerpt: "",
          keyImagesAdded: 0,
          keyImagesRemoved: 0,
        },
        document: source.document,
        plainText: source.plainText,
        documentHash: source.documentHash,
        authorId: input.userId,
        createdAt: now,
      });
    await transaction
      .update(cases)
      .set({
        latestSeq: seq,
        status: "draft",
        signedAt: null,
        holdUntil: null,
        updatedAt: now,
      })
      .where(eq(cases.id, row.id));
    if (row.signedAt)
      await forgetCaseRead(transaction, row.id, input.userId, row.signedAt);
    return { status: "draft" as CaseStatus, seq };
  });
};
