/**
 * Conclusion and review through the language model.
 *
 * Conclusion: the version `baseSeq` (it must still be the latest) is sent without its Conclusion
 * section; the answer `{ conclusion }` is checked (length, Latin-only characters), the Conclusion
 * section is replaced or appended, and a `conclusion` version is inserted in one transaction that
 * re-checks the base, so an edit saved meanwhile wins (409). Review: the latest version's text is
 * sent; of the answered `{ quote, problem, replacement }` items only those whose quote occurs
 * exactly once in the report, inside one text node, are kept, so applying one replaces exactly
 * that place. Both count against the deployment-wide daily cap (`llmDaily`).
 */
import { and, eq } from "drizzle-orm";
import { ERROR_CODES } from "@/modules/error/codes";
import { SERVER_CONFIG } from "@/server/config";
import { finalizeExpiredHolds, loadOwnedCase } from "@/server/cases/service";
import type { Database } from "@/server/db";
import { cases, keyImages, reportVersions } from "@/server/db/schema";
import { assertEpoch } from "@/server/epoch";
import { ApiError } from "@/server/http/errors";
import { consumeRateLimit } from "@/server/http/rateLimit";
import { completeStructured } from "@/server/llm";
import {
  CONCLUSION_PROMPT,
  CONCLUSION_SCHEMA,
  REVIEW_PROMPT,
  REVIEW_SCHEMA,
  wrapReport,
} from "@/server/assist/prompts";
import {
  textNodes,
  textWithoutConclusion,
  withConclusion,
} from "@/server/assist/sections";
import {
  checkDocument,
  collectKeyImageIds,
  isLatinText,
  versionStats,
  type DocumentNode,
} from "@/server/report/document";
import { caseGuard } from "@/modules/guard";
import { SUBSTITUTES } from "@/modules/report/schema";

/**
 * Cleans model text: the report schema's look-alike characters replaced, outer space trimmed.
 *
 * @param text - Model text.
 * @returns Clean text.
 */
const cleanModelText = (text: string): string =>
  [...text]
    .map((character) => SUBSTITUTES[character] ?? character)
    .join("")
    .trim();

/**
 * Spends one call of the deployment-wide daily cap.
 *
 * @param database - Database.
 * @param now - Current time.
 * @throws ApiError 429 LLM_DAILY_CAP with `Retry-After`.
 */
const spendDailyCap = async (database: Database, now: Date): Promise<void> => {
  try {
    await consumeRateLimit(database, "llmDaily", "all", now);
  } catch (error) {
    if (!(error instanceof ApiError) || error.status !== 429) throw error;
    throw new ApiError(
      429,
      ERROR_CODES.LLM_DAILY_CAP,
      "Daily model cap reached",
      {
        headers: error.options.headers,
      },
    );
  }
};

/**
 * Loads a writable case and its version `baseSeq`, which must be the latest.
 *
 * @param database - Database or transaction.
 * @param caseId - Case.
 * @param userId - User.
 * @param baseSeq - Version the client stands on.
 * @param lock - Lock the case row.
 * @returns The case row and the version.
 * @throws ApiError 404/403 (case), 423 REPORT_LOCKED (on hold, signed), 409 REPORT_VERSION_CONFLICT.
 */
const loadBase = async (
  database: Database,
  caseId: string,
  userId: string,
  baseSeq: number,
  lock: boolean,
) => {
  const row = await loadOwnedCase(database, caseId, userId, lock);
  if (!caseGuard("report.edit", { status: row.status }))
    throw new ApiError(
      423,
      ERROR_CODES.REPORT_LOCKED,
      `Report is ${row.status}`,
    );
  if (row.latestSeq !== baseSeq)
    throw new ApiError(
      409,
      ERROR_CODES.REPORT_VERSION_CONFLICT,
      "baseSeq is behind the latest version",
    );
  const [version] = await database
    .select()
    .from(reportVersions)
    .where(
      and(eq(reportVersions.caseId, caseId), eq(reportVersions.seq, baseSeq)),
    );
  if (!version)
    throw new ApiError(
      409,
      ERROR_CODES.INVALID_CASE_STATUS,
      "Case has no report",
    );
  return { row, version };
};

/**
 * Generates the Conclusion and saves it as a new version.
 *
 * @param database - Database.
 * @param input - Case, user and the version the client stands on.
 * @param now - Current time.
 * @returns The new version's metadata, the case status and the provider and model used.
 * @throws ApiError as {@link loadBase}; 429 LLM_DAILY_CAP; 502 LLM_FAILED (model failure or an
 *   answer of the wrong shape, length or characters); 503 LLM_NOT_CONFIGURED.
 */
export const generateConclusion = async (
  database: Database,
  input: { caseId: string; userId: string; baseSeq: number; epoch?: number },
  now: Date,
) => {
  await finalizeExpiredHolds(database, now, input.caseId);
  const { version } = await loadBase(
    database,
    input.caseId,
    input.userId,
    input.baseSeq,
    false,
  );
  await spendDailyCap(database, now);
  const { answer, model, provider } = await completeStructured({
    task: "conclusion",
    system: CONCLUSION_PROMPT,
    user: wrapReport(textWithoutConclusion(version.document as DocumentNode)),
    schema: CONCLUSION_SCHEMA,
  });
  const raw = (answer as { conclusion?: unknown })?.conclusion;
  const text = typeof raw === "string" ? cleanModelText(raw) : "";
  const { minChars, maxChars, title } = SERVER_CONFIG.llm.conclusion;
  if (text.length < minChars || text.length > maxChars || !isLatinText(text))
    throw new ApiError(
      502,
      ERROR_CODES.LLM_FAILED,
      "Model conclusion has the wrong length or characters",
    );
  return database.transaction(async (transaction) => {
    if (input.epoch !== undefined) await assertEpoch(transaction, input.epoch);
    const { row, version: base } = await loadBase(
      transaction,
      input.caseId,
      input.userId,
      input.baseSeq,
      true,
    );
    const document = withConclusion(base.document as DocumentNode, text, title);
    const known = await transaction
      .select({ id: keyImages.id })
      .from(keyImages)
      .where(eq(keyImages.caseId, row.id));
    const checked = checkDocument(document, new Set(known.map(({ id }) => id)));
    const seq = input.baseSeq + 1;
    const [inserted] = await transaction
      .insert(reportVersions)
      .values({
        caseId: row.id,
        seq,
        kind: "conclusion",
        stats: versionStats(checked, {
          plainText: base.plainText,
          keyImageIds: collectKeyImageIds(base.document),
        }),
        document,
        plainText: checked.plainText,
        documentHash: checked.hash,
        authorId: input.userId,
        createdAt: now,
      })
      .returning({
        seq: reportVersions.seq,
        kind: reportVersions.kind,
        createdAt: reportVersions.createdAt,
        authorId: reportVersions.authorId,
        stats: reportVersions.stats,
        document: reportVersions.document,
      });
    const status = row.status === "unread" ? "draft" : row.status;
    await transaction
      .update(cases)
      .set({ latestSeq: seq, status, updatedAt: now })
      .where(eq(cases.id, row.id));
    return { version: inserted, status, provider, model };
  });
};

/** One review remark. */
export interface ReviewSuggestion {
  quote: string;
  problem: string;
  replacement: string;
  /**
   * The top-level block the quote is in, for a stray paragraph repeated word for word: each copy is
   * its own suggestion, the whole block deleted. Omitted when the quote occurs once.
   */
  blockIndex?: number;
}

/**
 * Counts the occurrences of a text.
 *
 * @param haystack - Text searched.
 * @param needle - Text found.
 * @returns Non-overlapping occurrences.
 */
const occurrences = (haystack: string, needle: string): number =>
  needle ? haystack.split(needle).length - 1 : 0;

/**
 * Reviews the latest version with the model.
 *
 * @param database - Database.
 * @param input - Case, user and the version the client stands on.
 * @param now - Current time.
 * @returns The reviewed seq, the kept suggestions, and the provider and model used.
 * @throws ApiError as {@link generateConclusion}.
 */
export const reviewReport = async (
  database: Database,
  input: { caseId: string; userId: string; baseSeq: number },
  now: Date,
) => {
  await finalizeExpiredHolds(database, now, input.caseId);
  const { version } = await loadBase(
    database,
    input.caseId,
    input.userId,
    input.baseSeq,
    false,
  );
  const { maxSuggestions, maxQuoteChars, maxTextChars } =
    SERVER_CONFIG.llm.review;
  await spendDailyCap(database, now);
  const { answer, model, provider } = await completeStructured({
    task: "review",
    system: REVIEW_PROMPT,
    user: wrapReport(version.plainText.slice(0, maxTextChars)),
    schema: REVIEW_SCHEMA,
  });
  const items = (answer as { suggestions?: unknown })?.suggestions;
  if (!Array.isArray(items))
    throw new ApiError(
      502,
      ERROR_CODES.LLM_FAILED,
      "Model review has the wrong shape",
    );
  const texts = textNodes(version.document as DocumentNode);
  const seen = new Set<string>();
  const suggestions: ReviewSuggestion[] = [];
  for (const item of items as Partial<
    Record<keyof ReviewSuggestion, unknown>
  >[]) {
    if (suggestions.length >= maxSuggestions) break;
    if (
      typeof item?.quote !== "string" ||
      typeof item.problem !== "string" ||
      typeof item.replacement !== "string"
    )
      continue;
    const quote = item.quote;
    const problem = cleanModelText(item.problem);
    const replacement = cleanModelText(item.replacement);
    if (
      !quote.trim() ||
      quote.length > maxQuoteChars ||
      quote === replacement ||
      seen.has(quote) ||
      !isLatinText(replacement) ||
      !isLatinText(problem) ||
      occurrences(version.plainText, quote) !== 1 ||
      texts.reduce((total, text) => total + occurrences(text, quote), 0) !== 1
    ) {
      // A stray paragraph repeated word for word cannot be quoted once: each top-level block that
      // is exactly that text becomes its own deletion, addressed by its index.
      if (replacement.trim() || seen.has(quote)) continue;
      const blocks = (version.document as DocumentNode).content ?? [];
      blocks.forEach((block, blockIndex) => {
        if (
          suggestions.length < maxSuggestions &&
          textNodes(block).join("").trim() === quote.trim()
        )
          suggestions.push({ quote, problem, replacement: "", blockIndex });
      });
      seen.add(quote);
      continue;
    }
    seen.add(quote);
    suggestions.push({ quote, problem, replacement });
  }
  return { seq: version.seq, suggestions, provider, model };
};
