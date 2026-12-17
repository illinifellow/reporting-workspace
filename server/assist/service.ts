/**
 * Conclusion and review through the language model.
 *
 * Conclusion: the version `baseSeq` (it must still be the latest) is sent without its Conclusion
 * section; the answer `{ conclusion }` is checked (length, Latin-only characters), the Conclusion
 * section is replaced or appended, and a `conclusion` version is inserted in one transaction that
 * re-checks the base, so an edit saved meanwhile wins (409). Review: the latest version's text is
 * sent with its layout marked (`reviewText`) to the strongest configured model; each answered
 * `{ kind, quote, problem, replacement }` item becomes a `fix`, `delete` or `remark` suggestion
 * (`filterReview`): only an item that applies at exactly one place keeps Apply, the rest stay as
 * remarks; a stray paragraph repeated word for word is addressed by its `blockIndex`, one `delete`
 * per copy. The review has its own time limit (`llm.review.timeoutSeconds`). The deterministic
 * stray-text check (`straySuggestions`) runs first and its findings lead the list; when the model
 * fails (502, a timeout included) they are answered alone, with model `stray-check`. Both features
 * count against the deployment-wide daily cap (`llmDaily`).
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
import { completeStructured, getLlmProvider } from "@/server/llm";
import { isStrayParagraph, straySuggestions } from "@/server/assist/stray";

/** The `model` answered when only the stray-text check ran because the model failed. */
export const STRAY_CHECK_MODEL = "stray-check";
import {
  CONCLUSION_PROMPT,
  CONCLUSION_SCHEMA,
  REVIEW_KINDS,
  REVIEW_PROMPT,
  REVIEW_SCHEMA,
  wrapReport,
} from "@/server/assist/prompts";
import {
  reviewText,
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
  /**
   * `fix` — Apply replaces `quote` with `replacement`; `delete` — Apply removes `quote` (or, with
   * `blockIndex`, that whole block); `remark` — no automatic change: the reader acts himself
   * (`replacement` is suggested wording to show, possibly empty).
   */
  kind: ReviewKind;
  /** Exact text occurring once in the report (or in block `blockIndex`); empty when the remark has no place. */
  quote: string;
  problem: string;
  replacement: string;
  /**
   * The top-level block the quote is in, for a stray paragraph repeated word for word (each copy its
   * own deletion) or the later copy of a repeated real sentence: the whole block deleted. Omitted when the quote occurs once.
   */
  blockIndex?: number;
}

/** A kind of review item. */
export type ReviewKind = (typeof REVIEW_KINDS)[number];

/** Layout markers of the review text a model may copy into a quote. */
const LAYOUT_MARKER = /^(#{2,3} |- |\d+\. )/;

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
 * Turns the model's review items into suggestions the client can show and apply. Nothing the model
 * found is lost for want of a clean quote: an item that cannot be applied at exactly one place
 * becomes a `remark` (anchored when its quote occurs once, else without a quote). Rules:
 * - `fix`: quote once in the text and inside one text node, replacement Latin and different;
 * - `delete`: quote once inside one text node; stray text repeated as whole top-level blocks becomes
 *   one `delete` per block (`blockIndex`); a real sentence repeated keeps one `delete`, the later
 *   copy's whole block when that block is exactly the sentence, else a `remark`;
 * - otherwise `remark`; a quote that occurs once (within one line) is kept as its anchor;
 * - a missing or invalid kind is `delete` for an empty replacement, else `fix`; layout markers the
 *   model copied (`## `, `- `, `1. `) are taken off a quote that is not found with them;
 * - items without a problem sentence, exact repeats and items past `maxSuggestions` are dropped.
 *
 * @param items - The model's `suggestions` array.
 * @param document - The reviewed document.
 * @param plainText - Its plain text.
 * @returns The suggestions.
 */
export const filterReview = (
  items: unknown[],
  document: DocumentNode,
  plainText: string,
): ReviewSuggestion[] => {
  const { maxSuggestions, maxQuoteChars } = SERVER_CONFIG.llm.review;
  const texts = textNodes(document);
  const blocks = document.content ?? [];
  const seen = new Set<string>();
  const suggestions: ReviewSuggestion[] = [];
  const push = (suggestion: ReviewSuggestion): void => {
    const key = JSON.stringify([
      suggestion.kind,
      suggestion.quote,
      suggestion.replacement,
      suggestion.blockIndex,
      suggestion.quote ? "" : suggestion.problem,
    ]);
    if (suggestions.length >= maxSuggestions || seen.has(key)) return;
    seen.add(key);
    suggestions.push(suggestion);
  };
  for (const item of items as Partial<Record<string, unknown>>[]) {
    if (
      typeof item?.quote !== "string" ||
      typeof item.problem !== "string" ||
      typeof item.replacement !== "string"
    )
      continue;
    const problem = [...cleanModelText(item.problem)]
      .filter((character) => isLatinText(character))
      .join("")
      .trim();
    if (!problem) continue;
    let replacement = cleanModelText(item.replacement).replace(
      /\s*\n\s*/g,
      " ",
    );
    const kind: ReviewKind = REVIEW_KINDS.includes(item.kind as ReviewKind)
      ? (item.kind as ReviewKind)
      : replacement.trim()
        ? "fix"
        : "delete";
    let quote = item.quote;
    if (!occurrences(plainText, quote) && LAYOUT_MARKER.test(quote))
      quote = quote.replace(LAYOUT_MARKER, "");
    const usable = Boolean(quote.trim()) && quote.length <= maxQuoteChars;
    const inText = usable ? occurrences(plainText, quote) : 0;
    const inNodes = usable
      ? texts.reduce((total, text) => total + occurrences(text, quote), 0)
      : 0;
    const once = inText === 1 && inNodes === 1;
    if (
      kind === "fix" &&
      once &&
      quote !== replacement &&
      replacement &&
      isLatinText(replacement)
    ) {
      push({ kind, quote, problem, replacement });
      continue;
    }
    if (kind === "delete" && once) {
      push({ kind, quote, problem, replacement: "" });
      continue;
    }
    if (kind === "delete" && inText > 1) {
      const holders = blocks
        .map((block, blockIndex) => ({
          blockIndex,
          text: textNodes(block).join("").trim(),
        }))
        .filter(({ text }) => text.includes(quote.trim()));
      if (!replacement.trim() && isStrayParagraph(quote)) {
        // Stray text repeated word for word cannot be quoted once: each top-level block that is
        // exactly that text becomes its own deletion, addressed by its index.
        const matching = holders.filter(({ text }) => text === quote.trim());
        for (const { blockIndex } of matching)
          push({ kind, quote, problem, replacement: "", blockIndex });
        if (matching.length) continue;
      } else if (holders.length > 1) {
        // A real sentence repeated: only the later copy goes, as its whole block when the block is
        // exactly that sentence, else as a remark the reader acts on.
        const last = holders[holders.length - 1];
        if (last.text === quote.trim()) {
          push({
            kind,
            quote,
            problem,
            replacement: "",
            blockIndex: last.blockIndex,
          });
          continue;
        }
      }
    }
    if (kind !== "remark" && !isLatinText(replacement)) replacement = "";
    push({
      kind: "remark",
      quote: inText === 1 && !quote.includes("\n") ? quote : "",
      problem,
      replacement:
        replacement.trim() && replacement !== quote && isLatinText(replacement)
          ? replacement
          : "",
    });
  }
  return suggestions;
};

/**
 * Reviews the latest version with the model.
 *
 * @param database - Database.
 * @param input - Case, user and the version the client stands on.
 * @param now - Current time.
 * @returns The reviewed seq, the suggestions (see {@link filterReview}), and the provider and model used.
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
  const {
    maxTextChars,
    geminiModels,
    thinkingLevel,
    claudeModel,
    anthropicModel,
    anthropicEffort,
    timeoutSeconds,
  } = SERVER_CONFIG.llm.review;
  await spendDailyCap(database, now);
  const document = version.document as DocumentNode;
  const strays = straySuggestions(document, version.plainText);
  let result: Awaited<ReturnType<typeof completeStructured>>;
  try {
    result = await completeStructured({
      task: "review",
      system: REVIEW_PROMPT,
      user: wrapReport(reviewText(document).slice(0, maxTextChars)),
      schema: REVIEW_SCHEMA,
      tuning: {
        models: geminiModels,
        thinkingLevel,
        claudeModel,
        anthropicModel,
        anthropicEffort,
        timeoutSeconds,
      },
    });
  } catch (error) {
    // The stray-text check needs no model: what it found is shown even when the model failed.
    if (!strays.length || !(error instanceof ApiError) || error.status !== 502)
      throw error;
    return {
      seq: version.seq,
      suggestions: filterReview(strays, document, version.plainText),
      provider: getLlmProvider().name,
      model: STRAY_CHECK_MODEL,
    };
  }
  const { answer, model, provider } = result;
  const items = (answer as { suggestions?: unknown })?.suggestions;
  if (!Array.isArray(items))
    throw new ApiError(
      502,
      ERROR_CODES.LLM_FAILED,
      "Model review has the wrong shape",
    );
  return {
    seq: version.seq,
    suggestions: filterReview(
      [...strays, ...items],
      document,
      version.plainText,
    ),
    provider,
    model,
  };
};
