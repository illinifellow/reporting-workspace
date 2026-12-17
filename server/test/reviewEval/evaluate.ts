/**
 * The review evaluation: each report of `corpus.yaml` goes through what the server does when the
 * reader asks for a review — the stray-text check, the model's answer and the filter that turns both
 * into suggestions ({@link filterReview}) — and the suggestions are judged against the expected
 * ones.
 *
 * The model's answers are recorded (`recordings.json`, keyed by the prompt and the text the model
 * reads), so a run replays them without the network; a recording run (`scripts/reviewEval.ts`) asks
 * the configured model for the ones missing. The stray-text check needs no model and is judged on
 * its own against each report's `stray` list.
 */
import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { REVIEW_PROMPT, wrapReport } from "@/server/assist/prompts";
import { reviewText } from "@/server/assist/sections";
import { filterReview, type ReviewSuggestion } from "@/server/assist/service";
import { straySuggestions } from "@/server/assist/stray";
import { SERVER_CONFIG } from "@/server/config";
import { checkDocument, type DocumentNode } from "@/server/report/document";
import rawCorpus from "@/server/test/reviewEval/corpus.yaml";

/** The folder of the evaluation's data. */
export const EVAL_DIR = path.join(process.cwd(), "server/test/reviewEval");

/** One expected suggestion. */
export interface Expectation {
  /** Kinds that satisfy it. */
  kinds: ReviewSuggestion["kind"][];
  /** Text the suggestion's quote must contain; any quote when omitted. */
  quote?: string;
  /** Case-insensitive pattern the problem sentence must match; any when omitted. */
  problem?: string;
}

/** One report of the corpus. */
export interface CorpusItem {
  id: string;
  about: string;
  /** The report as the review reads it (see `corpus.yaml`). */
  report: string;
  /** What the whole review must suggest. */
  expect: Expectation[];
  /** What the stray-text check alone must suggest, and nothing else. */
  stray: Expectation[];
  /** No suggestion beyond `expect` allowed. */
  exact?: boolean;
}

/** The corpus. */
export const CORPUS = rawCorpus as CorpusItem[];

/** A recorded model answer. */
export interface RecordedAnswer {
  /** Provider and model that gave it, for the record. */
  provider: string;
  model: string;
  /** The raw answer (`{ suggestions: [...] }`). */
  answer: unknown;
}

/** Recorded answers by key. */
export type Recordings = Record<string, RecordedAnswer>;

/** A judged report. */
export interface Outcome {
  item: CorpusItem;
  key: string;
  suggestions: ReviewSuggestion[];
  passed: boolean;
  why: string;
}

/** Why a report could not be judged: its model answer is not recorded. */
export const NO_RECORDING = "no recording of the model's answer";

/**
 * Builds the report document from its corpus text: `## ` a level-2 heading, `### ` a level-3 one,
 * runs of `- ` lines one bullet list, every other non-empty line a paragraph.
 *
 * @param report - The corpus text.
 * @returns The ProseMirror document.
 */
export const documentOf = (report: string): DocumentNode => {
  const content: DocumentNode[] = [];
  const paragraph = (text: string): DocumentNode => ({
    type: "paragraph",
    content: [{ type: "text", text }],
  });
  for (const line of report.split("\n")) {
    if (!line.trim()) continue;
    const heading = /^(#{2,3}) (.*)$/.exec(line);
    if (heading) {
      content.push({
        type: "heading",
        attrs: { level: heading[1].length },
        content: [{ type: "text", text: heading[2] }],
      });
      continue;
    }
    if (line.startsWith("- ")) {
      const item: DocumentNode = {
        type: "listItem",
        content: [paragraph(line.slice(2))],
      };
      const last = content.at(-1);
      if (last?.type === "bulletList") last.content?.push(item);
      else content.push({ type: "bulletList", content: [item] });
      continue;
    }
    content.push(paragraph(line));
  }
  return { type: "doc", content };
};

/**
 * The review request of a report, as `reviewReport` builds it, and its recording key.
 *
 * @param item - The report.
 * @returns The document, its plain text, the text the model reads and the key (prompt and text, hashed).
 */
export const reviewRequest = (item: CorpusItem) => {
  const document = documentOf(item.report);
  const { plainText } = checkDocument(document, null);
  const user = wrapReport(
    reviewText(document).slice(0, SERVER_CONFIG.llm.review.maxTextChars),
  );
  const key = createHash("sha256")
    .update(REVIEW_PROMPT)
    .update("\n")
    .update(user)
    .digest("hex")
    .slice(0, 32);
  return { document, plainText, user, key };
};

/**
 * Whether a suggestion satisfies an expectation.
 *
 * @param expectation - The expectation.
 * @param suggestion - The suggestion.
 * @returns True when kind, quote and problem all fit.
 */
const satisfies = (
  expectation: Expectation,
  suggestion: ReviewSuggestion,
): boolean =>
  expectation.kinds.includes(suggestion.kind) &&
  (expectation.quote === undefined ||
    suggestion.quote.includes(expectation.quote)) &&
  (expectation.problem === undefined ||
    new RegExp(expectation.problem, "i").test(suggestion.problem));

/**
 * Judges suggestions: every expectation met by its own suggestion, and with `exact` nothing else.
 *
 * @param expected - The expectations.
 * @param suggestions - The suggestions.
 * @param exact - Whether other suggestions fail the judgement.
 * @returns Empty when passed, else why not.
 */
export const judge = (
  expected: readonly Expectation[],
  suggestions: readonly ReviewSuggestion[],
  exact: boolean,
): string => {
  const left = [...suggestions];
  const unmet: Expectation[] = [];
  for (const expectation of expected) {
    const index = left.findIndex((suggestion) =>
      satisfies(expectation, suggestion),
    );
    if (index < 0) unmet.push(expectation);
    else left.splice(index, 1);
  }
  if (unmet.length) return `missing ${JSON.stringify(unmet)}`;
  if (exact && left.length) return `unexpected ${JSON.stringify(left)}`;
  return "";
};

/**
 * The stray-text check alone on a report, through the server filter.
 *
 * @param item - The report.
 * @returns The suggestions and why they fail its `stray` list (empty when they pass).
 */
export const evaluateStray = (
  item: CorpusItem,
): { suggestions: ReviewSuggestion[]; why: string } => {
  const { document, plainText } = reviewRequest(item);
  const suggestions = filterReview(
    straySuggestions(document, plainText),
    document,
    plainText,
  );
  return { suggestions, why: judge(item.stray, suggestions, true) };
};

/** Asks the model for a review: the raw answer, with the provider and model that gave it. */
export type AskModel = (user: string) => Promise<RecordedAnswer>;

/**
 * Reviews a report as `reviewReport` does: the stray-text check's items first, then the model's,
 * through the server filter. The model's answer is replayed from `recordings`, or asked with `ask`
 * and recorded there.
 *
 * @param item - The report.
 * @param recordings - Recorded answers; a new answer is added.
 * @param ask - Asks the model; without it a missing recording fails the report.
 * @returns The judged outcome.
 * @throws Error when `ask` fails.
 */
export const evaluate = async (
  item: CorpusItem,
  recordings: Recordings,
  ask?: AskModel,
): Promise<Outcome> => {
  const { document, plainText, user, key } = reviewRequest(item);
  if (!recordings[key] && ask) recordings[key] = await ask(user);
  const recorded = recordings[key];
  if (!recorded)
    return { item, key, suggestions: [], passed: false, why: NO_RECORDING };
  const items = (recorded.answer as { suggestions?: unknown })?.suggestions;
  const suggestions = filterReview(
    [
      ...straySuggestions(document, plainText),
      ...(Array.isArray(items) ? items : []),
    ],
    document,
    plainText,
  );
  const why = Array.isArray(items)
    ? judge(item.expect, suggestions, Boolean(item.exact))
    : "the recorded answer has the wrong shape";
  return { item, key, suggestions, passed: !why, why };
};

/**
 * @returns The recorded answers on disk (empty when none yet).
 */
export const readRecordings = (): Recordings => {
  const file = path.join(EVAL_DIR, "recordings.json");
  return fs.existsSync(file)
    ? (JSON.parse(fs.readFileSync(file, "utf8")) as Recordings)
    : {};
};

/**
 * Writes the recorded answers, sorted by key so a diff shows only what changed.
 *
 * @param recordings - The answers.
 */
export const writeRecordings = (recordings: Recordings): void => {
  const sorted = Object.fromEntries(
    Object.entries(recordings).sort(([left], [right]) =>
      left.localeCompare(right),
    ),
  );
  fs.writeFileSync(
    path.join(EVAL_DIR, "recordings.json"),
    `${JSON.stringify(sorted, null, 1)}\n`,
  );
};
