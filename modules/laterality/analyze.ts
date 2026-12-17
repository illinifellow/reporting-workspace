/**
 * The laterality check: reads a report document for sides that disagree, without a model.
 *
 * The text is split into sections (headings, or a paragraph opening with a section title), blocks and
 * sentences; each side word ("left", "right", "bilateral") that sits near a structure word
 * ("foraminal", "facet", …) becomes a mention of level + structure + side, the level taken from the
 * sentence or, without one, from the block's last level ("L4–L5: … right foraminal narrowing").
 * Rules (each switchable in `config.yaml`):
 * - `findingsConclusion` — Findings and Conclusion give one level and structure different sides; the
 *   fix puts the Findings side into the Conclusion phrase;
 * - `bilateralMismatch` — bilateral in one section, one side only in another; when Findings give
 *   one answer, the fix puts it into the Conclusion phrase;
 * - `sentenceContradiction` — one clause gives one level and structure both sides, not joined as
 *   "left and right"; two fixes (keep left, keep right), or one ("bilateral") when the clause names
 *   the structure for each side ("right foraminal and left foraminal");
 * - `captionText` — a key image's caption (side from the DICOM geometry, level from the level map)
 *   disagrees with the text right before or after the image; when one phrase of that text names
 *   the other side, the fix gives it the image's side;
 * - `historyNotAddressed` — the clinical history names a side the report never mentions (info); the
 *   fix adds a suggested sentence (`phrases` in the config) after the last Conclusion sentence.
 * Pure code: config in, issues out.
 */
import { z } from "zod";
import { parseConfig } from "@/config";
import rawConfig from "@/modules/laterality/config.yaml";
import type { DocumentNode } from "@/modules/report/schema";

/** Validated `config.yaml`. */
export const LATERALITY_CONFIG = parseConfig(
  z
    .object({
      debounceMs: z.number().int().nonnegative(),
      sections: z
        .object({
          history: z.array(z.string().min(1)),
          findings: z.array(z.string().min(1)),
          conclusion: z.array(z.string().min(1)),
        })
        .strict(),
      sides: z
        .object({
          left: z.array(z.string().min(1)).min(1),
          right: z.array(z.string().min(1)).min(1),
          bilateral: z.array(z.string().min(1)).min(1),
        })
        .strict(),
      structures: z.record(z.string(), z.array(z.string().min(1)).min(1)),
      sideReach: z.number().int().min(1),
      joiners: z.array(z.string().min(1)),
      phrases: z.object({ historyNotAddressed: z.string().min(1) }).strict(),
      rules: z
        .object({
          findingsConclusion: z.boolean(),
          bilateralMismatch: z.boolean(),
          sentenceContradiction: z.boolean(),
          captionText: z.boolean(),
          historyNotAddressed: z.boolean(),
        })
        .strict(),
    })
    .strict(),
  rawConfig,
  "modules/laterality/config.yaml",
);

/** The config's shape. */
export type LateralityConfig = typeof LATERALITY_CONFIG;

/** A side. */
export type Side = "left" | "right" | "bilateral";

/** A report section. */
export type Section = "history" | "findings" | "conclusion" | "other";

/** A rule's id. */
export type LateralityRule = keyof LateralityConfig["rules"];

/** One side mentioned in the text. */
export interface Mention {
  /** Normalized level (`L4-L5`, `S1`), or `null` when the sentence and block give none. */
  level: string | null;
  /** Structure key from the config. */
  structure: string;
  side: Side;
  section: Section;
  /** Index of the top-level block holding it. */
  blockIndex: number;
  /** Index of the sentence within the block. */
  sentenceIndex: number;
  /** The side word as written ("Right"). */
  sideWord: string;
  /** Offset of the side word within its sentence. */
  sideOffset: number;
  /** The exact phrase to point at: the side word through the structure word. */
  quote: string;
}

/** One remark of the check. */
export interface LateralityIssue {
  /** Stable while the text it points at stays: rule, block and quote. */
  id: string;
  rule: LateralityRule;
  severity: "warning" | "info";
  /** Top-level block the remark points at. */
  blockIndex: number;
  /** Exact phrase inside that block to highlight (may be empty for a whole-report remark). */
  quote: string;
  /** Values of the copy's placeholders. */
  params: Record<string, string>;
  /** Ways to resolve it: one when the answer is clear, two when the reader has to choose. */
  fixes?: LateralityFix[];
}

/** One way to resolve a remark: replace `quote` in block `blockIndex` with `replacement`. */
export interface LateralityFix {
  /** Key of the fix's label in the rule's copy (`fixes.<label>`). */
  label: string;
  blockIndex: number;
  /** Exact phrase to replace (first occurrence in the block). */
  quote: string;
  replacement: string;
  /** Phrase to select after the edit (a suggested sentence the reader reviews), or omitted. */
  select?: string;
}

/** What the check reads besides the document. */
export interface AnalyzeInput {
  document: DocumentNode;
  /** The patient's clinical history from the case (read when the report has no history section). */
  clinicalHistory?: string;
}

/**
 * Escapes a phrase for a regular expression.
 *
 * @param text - Phrase.
 * @returns Escaped text.
 */
const escape = (text: string): string =>
  text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/**
 * Inline text of a node.
 *
 * @param node - Node.
 * @returns Its text, inline children joined.
 */
const textOf = (node: DocumentNode): string =>
  node.text ?? (node.content ?? []).map(textOf).join("");

/**
 * Normalizes a level.
 *
 * @param match - A regex match of the level pattern.
 * @returns `L4-L5` for "L4–5", "L4/L5", "L4-L5"; `S1` for a single segment.
 */
const levelOf = (match: RegExpExecArray): string => {
  const [, region, first, secondRegion, second] = match;
  const upper = region.toUpperCase();
  if (!second) return `${upper}${first}`;
  return `${upper}${first}-${(secondRegion ?? upper).toUpperCase()}${second}`;
};

/** A level: C2, T12, L4–L5, L4-5, L5/S1, L5–S1. */
const LEVEL_PATTERN =
  /\b([CTLS])(\d{1,2})(?:\s*[-–/]\s*([CTLS])?(\d{1,2}))?\b/gi;

/** Words around "T1" / "T2" that make it an MRI sequence, not a thoracic level. */
const SEQUENCE_BEFORE = /(?:sag|ax|cor|axial|sagittal|coronal|stir)\W*$/i;
const SEQUENCE_AFTER =
  /^\s*(?:\*|-?weighted|w\b|stir|flair|fs\b|fat|images?\b|sequences?\b|signal)/i;

/**
 * Lists the levels of a text in order.
 *
 * @param text - Text.
 * @returns Normalized levels; "T1" / "T2" next to a sequence word ("Sag T2", "T2-weighted") is the
 *   MRI sequence and is left out.
 */
export const levelsIn = (text: string): string[] => {
  const levels: string[] = [];
  LEVEL_PATTERN.lastIndex = 0;
  let match: RegExpExecArray | null;
  while ((match = LEVEL_PATTERN.exec(text))) {
    const single = !match[4];
    if (
      single &&
      match[1].toUpperCase() === "T" &&
      Number(match[2]) <= 2 &&
      (SEQUENCE_BEFORE.test(
        text.slice(Math.max(0, match.index - 12), match.index),
      ) ||
        SEQUENCE_AFTER.test(text.slice(match.index + match[0].length)))
    )
      continue;
    levels.push(levelOf(match));
  }
  return levels;
};

/**
 * Splits text into sentences, keeping offsets.
 *
 * @param text - Block text.
 * @returns Sentences with their start offset.
 */
const sentencesOf = (text: string): { text: string; start: number }[] => {
  const sentences: { text: string; start: number }[] = [];
  const pattern = /[^.!?]+(?:[.!?]+|$)/g;
  let match: RegExpExecArray | null;
  while ((match = pattern.exec(text)))
    if (match[0].trim()) sentences.push({ text: match[0], start: match.index });
  return sentences;
};

/**
 * Reads which section a title starts.
 *
 * @param title - Heading text or a paragraph's opening.
 * @param config - Config.
 * @returns The section, or `null` when the title names none.
 */
const sectionOfTitle = (
  title: string,
  config: LateralityConfig,
): Exclude<Section, "other"> | null => {
  const normalized = title
    .trim()
    .replace(/[.:]+$/, "")
    .toLowerCase();
  for (const section of ["history", "findings", "conclusion"] as const)
    if (config.sections[section].includes(normalized)) return section;
  return null;
};

/**
 * The section a paragraph opens ("Clinical history. Low back pain…").
 *
 * @param text - Paragraph text.
 * @param config - Config.
 * @returns The section, or `null`.
 */
const sectionOfLeadIn = (
  text: string,
  config: LateralityConfig,
): Exclude<Section, "other"> | null => {
  const match = /^\s*([A-Za-z][A-Za-z ]{1,40}?)\s*[.:]/.exec(text);
  return match ? sectionOfTitle(match[1], config) : null;
};

/** A text block of the document with what the check needs. */
interface TextBlock {
  blockIndex: number;
  section: Section;
  text: string;
  /** Whether this is a key image caption. */
  caption: boolean;
}

/**
 * Lists the document's text blocks with their sections.
 *
 * @param document - Document.
 * @param config - Config.
 * @returns Blocks in order (list items flattened under their list's index; captions marked).
 */
export const textBlocksOf = (
  document: DocumentNode,
  config: LateralityConfig = LATERALITY_CONFIG,
): TextBlock[] => {
  const blocks: TextBlock[] = [];
  let section: Section = "other";
  (document.content ?? []).forEach((node, blockIndex) => {
    if (node.type === "heading") {
      section = sectionOfTitle(textOf(node), config) ?? "other";
      return;
    }
    if (node.type === "keyImage") {
      const caption = node.content?.find((child) => child.type === "caption");
      if (caption)
        blocks.push({
          blockIndex,
          section,
          text: textOf(caption),
          caption: true,
        });
      return;
    }
    const collect = (current: DocumentNode) => {
      if (current.type === "paragraph") {
        const text = textOf(current);
        const leadIn = sectionOfLeadIn(text, config);
        if (leadIn) section = leadIn;
        blocks.push({ blockIndex, section, text, caption: false });
        return;
      }
      current.content?.forEach(collect);
    };
    collect(node);
  });
  return blocks;
};

/**
 * Builds the side and structure matchers of a config.
 *
 * @param config - Config.
 * @returns A side pattern and the structure phrases, longest first.
 */
const matchersOf = (config: LateralityConfig) => {
  const sideWords = (Object.keys(config.sides) as Side[]).flatMap((side) =>
    config.sides[side].map((word) => ({ side, word })),
  );
  const sidePattern = new RegExp(
    `\\b(${sideWords
      .map(({ word }) => escape(word))
      .sort((a, b) => b.length - a.length)
      .join("|")})\\b`,
    "gi",
  );
  const structures = Object.entries(config.structures)
    .flatMap(([key, words]) => words.map((word) => ({ key, word })))
    .sort((a, b) => b.word.length - a.word.length);
  const sideOf = (word: string): Side =>
    sideWords.find((entry) => entry.word.toLowerCase() === word.toLowerCase())
      ?.side ?? "bilateral";
  return { sidePattern, structures, sideOf };
};

/**
 * Finds the structure a side word attaches to: within `sideReach` words after it, else before it.
 *
 * @param sentence - Sentence text.
 * @param sideStart - Offset of the side word.
 * @param sideEnd - Offset after it.
 * @param structures - Structure phrases, longest first.
 * @param reach - Words to look across.
 * @returns The structure key and the quote's span within the sentence, or `null`.
 */
const structureNear = (
  sentence: string,
  sideStart: number,
  sideEnd: number,
  structures: { key: string; word: string }[],
  reach: number,
): { key: string; start: number; end: number } | null => {
  const after = sentence.slice(sideEnd);
  const afterWords = after.split(/(\s+)/);
  const afterWindow = afterWords.slice(0, reach * 2 + 1).join("");
  for (const { key, word } of structures) {
    const match = new RegExp(`\\b${escape(word)}\\b`, "i").exec(afterWindow);
    if (match && !/[,;:]/.test(afterWindow.slice(0, match.index)))
      return {
        key,
        start: sideStart,
        end: sideEnd + match.index + match[0].length,
      };
  }
  const before = sentence.slice(0, sideStart);
  const beforeWords = before.split(/(\s+)/);
  const windowText = beforeWords.slice(-(reach * 2 + 1)).join("");
  const windowStart = before.length - windowText.length;
  for (const { key, word } of structures) {
    const pattern = new RegExp(`\\b${escape(word)}\\b`, "gi");
    let match: RegExpExecArray | null;
    let last: RegExpExecArray | null = null;
    while ((match = pattern.exec(windowText))) last = match;
    if (last && !/[,;:]/.test(windowText.slice(last.index)))
      return { key, start: windowStart + last.index, end: sideEnd };
  }
  return null;
};

/**
 * Extracts the side mentions of a document.
 *
 * @param blocks - Text blocks ({@link textBlocksOf}).
 * @param config - Config.
 * @returns Every side word attached to a structure, captions excluded.
 */
export const mentionsOf = (
  blocks: TextBlock[],
  config: LateralityConfig = LATERALITY_CONFIG,
): Mention[] => {
  const { sidePattern, structures, sideOf } = matchersOf(config);
  const mentions: Mention[] = [];
  for (const block of blocks) {
    if (block.caption) continue;
    let blockLevel: string | null = null;
    sentencesOf(block.text).forEach((sentence, sentenceIndex) => {
      const levels = levelsIn(sentence.text);
      const level = levels.length ? levels[levels.length - 1] : blockLevel;
      sidePattern.lastIndex = 0;
      let match: RegExpExecArray | null;
      while ((match = sidePattern.exec(sentence.text))) {
        const near = structureNear(
          sentence.text,
          match.index,
          match.index + match[0].length,
          structures,
          config.sideReach,
        );
        if (!near) continue;
        // The level nearest before the side word wins in a sentence naming several.
        const before = levelsIn(sentence.text.slice(0, match.index));
        mentions.push({
          level: before.length ? before[before.length - 1] : level,
          structure: near.key,
          side: sideOf(match[0]),
          section: block.section,
          blockIndex: block.blockIndex,
          sentenceIndex,
          sideWord: match[0],
          sideOffset: match.index,
          quote: sentence.text.slice(near.start, near.end),
        });
      }
      if (levels.length) blockLevel = levels[levels.length - 1];
    });
  }
  return mentions;
};

/**
 * Keeps the capitalisation of the word replaced.
 *
 * @param original - Word as written ("Left").
 * @param replacement - New word ("right").
 * @returns The replacement in the original's case.
 */
const matchCase = (original: string, replacement: string): string =>
  original[0] === original[0].toUpperCase()
    ? replacement[0].toUpperCase() + replacement.slice(1)
    : replacement;

/**
 * Fills `{name}` placeholders of a config phrase.
 *
 * @param template - Phrase with placeholders.
 * @param values - Values by name.
 * @returns The phrase; an unknown placeholder throws, naming it.
 */
const formatTemplate = (
  template: string,
  values: Record<string, string>,
): string =>
  template.replace(/\{(\w+)\}/g, (_, name: string) => {
    if (!(name in values))
      throw new Error(
        `laterality phrase placeholder {${name}} has no value; expected one of ${Object.keys(values).join(", ")}`,
      );
    return values[name];
  });

/**
 * The fix that gives a mention another side.
 *
 * @param mention - The mention to change.
 * @param side - The side it takes.
 * @returns A `fix` that replaces the side word inside the mention's quote, capital kept.
 */
const sideFix = (mention: Mention, side: Side): LateralityFix => ({
  label: "fix",
  blockIndex: mention.blockIndex,
  quote: mention.quote,
  replacement: mention.quote.replace(
    mention.sideWord,
    matchCase(mention.sideWord, side),
  ),
});

/**
 * Runs the laterality check.
 *
 * @param input - The document and the case's clinical history.
 * @param config - Config (tests pass their own).
 * @returns The remarks, in document order of the place they point at.
 */
export const analyzeLaterality = (
  input: AnalyzeInput,
  config: LateralityConfig = LATERALITY_CONFIG,
): LateralityIssue[] => {
  const blocks = textBlocksOf(input.document, config);
  const mentions = mentionsOf(blocks, config);
  const issues: LateralityIssue[] = [];
  const add = (issue: Omit<LateralityIssue, "id">) => {
    const id = `${issue.rule}:${issue.blockIndex}:${issue.quote}`;
    if (!issues.some((existing) => existing.id === id))
      issues.push({ ...issue, id });
  };
  const keyOf = (mention: Mention) => `${mention.level}|${mention.structure}`;
  const byKey = new Map<string, Mention[]>();
  for (const mention of mentions) {
    if (!mention.level) continue;
    const list = byKey.get(keyOf(mention)) ?? [];
    list.push(mention);
    byKey.set(keyOf(mention), list);
  }
  for (const list of byKey.values()) {
    const findings = list.filter((mention) => mention.section === "findings");
    const conclusion = list.filter(
      (mention) => mention.section === "conclusion",
    );
    const findingsSides = new Set(findings.map((mention) => mention.side));
    if (config.rules.findingsConclusion && findingsSides.size === 1) {
      const [expected] = [...findingsSides];
      if (expected !== "bilateral")
        for (const mention of conclusion)
          if (mention.side !== "bilateral" && mention.side !== expected)
            add({
              rule: "findingsConclusion",
              severity: "warning",
              blockIndex: mention.blockIndex,
              quote: mention.quote,
              params: {
                expected,
                found: mention.side,
                level: mention.level ?? "",
                structure: mention.structure,
                section: mention.section,
              },
              fixes: [sideFix(mention, expected)],
            });
    }
    if (
      config.rules.bilateralMismatch &&
      findings.length &&
      conclusion.length
    ) {
      const conclusionSides = new Set(
        conclusion.map((mention) => mention.side),
      );
      const oneSided = (sides: Set<Side>) =>
        !sides.has("bilateral") && sides.size === 1;
      if (
        (findingsSides.has("bilateral") && oneSided(conclusionSides)) ||
        (conclusionSides.has("bilateral") && oneSided(findingsSides))
      ) {
        // Findings are the source: when they give one side for this level and structure, the
        // Conclusion phrase that differs takes it (bilateral → that side, a side → bilateral).
        const [expected] = findingsSides.size === 1 ? [...findingsSides] : [];
        const target =
          (expected &&
            conclusion.find((mention) => mention.side !== expected)) ||
          conclusion[0];
        add({
          rule: "bilateralMismatch",
          severity: "warning",
          blockIndex: target.blockIndex,
          quote: target.quote,
          params: {
            level: target.level ?? "",
            structure: target.structure,
            side: [...findingsSides, ...conclusionSides].find(
              (side) => side !== "bilateral",
            ) as string,
            expected: expected ?? "",
          },
          ...(expected && target.side !== expected
            ? { fixes: [sideFix(target, expected)] }
            : {}),
        });
      }
    }
  }
  if (config.rules.sentenceContradiction) {
    const bySentence = new Map<string, Mention[]>();
    for (const mention of mentions) {
      if (!mention.level || mention.side === "bilateral") continue;
      const key = `${mention.blockIndex}|${mention.sentenceIndex}|${keyOf(mention)}`;
      bySentence.set(key, [...(bySentence.get(key) ?? []), mention]);
    }
    const joiner = new RegExp(
      `(?:^|\\W)(?:${config.joiners.map(escape).join("|")})(?:\\W|$)`,
      "i",
    );
    const structureWord = new RegExp(
      `\\b(?:${Object.values(config.structures).flat().map(escape).join("|")})\\b`,
      "i",
    );
    for (const list of bySentence.values()) {
      const block = blocks.find(
        (candidate) =>
          candidate.blockIndex === list[0].blockIndex && !candidate.caption,
      );
      const sentence = block
        ? (sentencesOf(block.text)[list[0].sentenceIndex]?.text ?? "")
        : "";
      // "moderate right and mild left foraminal stenosis" joins two sides; a second side named
      // apart from the first (after the structure, another clause) contradicts it.
      const contradicting = list.find((mention, index) => {
        const previous = list[index - 1];
        if (!previous || previous.side === mention.side) return false;
        const between = sentence.slice(
          previous.sideOffset + previous.sideWord.length,
          mention.sideOffset,
        );
        // Separate clauses describe separate findings ("left … osteophyte, small right … complex").
        if (/[,;]/.test(between)) return false;
        return !(joiner.test(between) && !structureWord.test(between));
      });
      if (!contradicting) continue;
      const first = list[list.indexOf(contradicting) - 1];
      // The span from the first side word through the second one carries both choices.
      const span = sentence.slice(
        first.sideOffset,
        contradicting.sideOffset + contradicting.sideWord.length,
      );
      const between = span.slice(
        first.sideWord.length,
        span.length - contradicting.sideWord.length,
      );
      // "right foraminal and left foraminal narrowing": one structure named for both sides.
      const bothSides = new RegExp(
        `^\\s*(?:${Object.values(config.structures).flat().map(escape).join("|")})\\s+(?:${config.joiners.map(escape).join("|")})\\s*$`,
        "i",
      ).test(between);
      const keep = (side: Side): LateralityFix => ({
        label: side === "left" ? "keepLeft" : "keepRight",
        blockIndex: contradicting.blockIndex,
        quote: span,
        replacement:
          side === first.side
            ? `${first.sideWord}${between}${matchCase(contradicting.sideWord, side)}`
            : `${matchCase(first.sideWord, side)}${between}${contradicting.sideWord}`,
      });
      add({
        rule: "sentenceContradiction",
        severity: "warning",
        blockIndex: contradicting.blockIndex,
        quote: contradicting.quote,
        params: {
          level: contradicting.level ?? "",
          structure: contradicting.structure,
        },
        fixes: bothSides
          ? [
              {
                label: "bilateral",
                blockIndex: contradicting.blockIndex,
                quote: span,
                replacement: matchCase(
                  first.sideWord,
                  config.sides.bilateral[0],
                ),
              },
            ]
          : [keep("left"), keep("right")],
      });
    }
  }
  if (config.rules.captionText) {
    const { sidePattern, sideOf } = matchersOf(config);
    blocks.forEach((block, index) => {
      if (!block.caption) return;
      sidePattern.lastIndex = 0;
      const sideMatch = sidePattern.exec(block.text);
      const captionSide = sideMatch ? sideOf(sideMatch[0]) : null;
      const captionLevels = levelsIn(block.text);
      const neighbours = [blocks[index - 1], blocks[index + 1]].filter(
        (neighbour): neighbour is TextBlock =>
          Boolean(neighbour && !neighbour.caption),
      );
      const near = mentions.filter((mention) =>
        neighbours.some(
          (neighbour) => neighbour.blockIndex === mention.blockIndex,
        ),
      );
      const nearSides = new Set(near.map((mention) => mention.side));
      const sideDisagrees =
        captionSide !== null &&
        captionSide !== "bilateral" &&
        nearSides.size > 0 &&
        !nearSides.has(captionSide) &&
        !nearSides.has("bilateral");
      const nearLevels = new Set(
        neighbours.flatMap((neighbour) => levelsIn(neighbour.text)),
      );
      const levelDisagrees =
        captionLevels.length > 0 &&
        nearLevels.size > 0 &&
        !captionLevels.some((level) => nearLevels.has(level));
      if (!sideDisagrees && !levelDisagrees) return;
      // The caption is built from the DICOM geometry at capture: the one phrase of the text that
      // names the other side takes the image's side. A level slip or several phrases stay a pointer.
      const disagreeing = near.filter(
        (mention) => mention.side !== captionSide,
      );
      const textFix =
        sideDisagrees && !levelDisagrees && disagreeing.length === 1
          ? sideFix(disagreeing[0], captionSide as Side)
          : null;
      add({
        rule: "captionText",
        severity: "warning",
        blockIndex: block.blockIndex,
        quote:
          sideDisagrees && sideMatch ? sideMatch[0] : (captionLevels[0] ?? ""),
        params: {
          captionSide: sideDisagrees ? (captionSide as string) : "",
          textSide: sideDisagrees ? [...nearSides].join("/") : "",
          captionLevel: levelDisagrees ? ` at ${captionLevels.join(", ")}` : "",
          textLevel: levelDisagrees ? ` at ${[...nearLevels].join(", ")}` : "",
        },
        ...(textFix ? { fixes: [textFix] } : {}),
      });
    });
  }
  if (config.rules.historyNotAddressed) {
    const historyText =
      blocks
        .filter((block) => block.section === "history" && !block.caption)
        .map((block) => block.text)
        .join(" ") ||
      (input.clinicalHistory ?? "");
    const { sidePattern, sideOf } = matchersOf(config);
    sidePattern.lastIndex = 0;
    const historySides = new Set<Side>();
    let match: RegExpExecArray | null;
    while ((match = sidePattern.exec(historyText)))
      historySides.add(sideOf(match[0]));
    const reportSides = new Set(
      mentions
        .filter((mention) => mention.section !== "history")
        .map((mention) => mention.side),
    );
    for (const side of historySides)
      if (
        side !== "bilateral" &&
        !reportSides.has(side) &&
        !reportSides.has("bilateral")
      ) {
        const historyBlock = blocks.find(
          (block) => block.section === "history",
        );
        const quoteMatch = historyBlock
          ? new RegExp(`\\b${escape(side)}\\b`, "i").exec(historyBlock.text)
          : null;
        // The suggested sentence goes after the last sentence of Conclusion (else Findings), selected
        // so the reader rewords or removes it.
        const answerBlock = [...blocks]
          .reverse()
          .find(
            (block) =>
              !block.caption &&
              block.text.trim() &&
              (block.section === "conclusion" ||
                (block.section === "findings" &&
                  !blocks.some((other) => other.section === "conclusion"))),
          );
        const lastSentence = answerBlock
          ? (sentencesOf(answerBlock.text).at(-1)?.text.trim() ?? "")
          : "";
        const phrase = formatTemplate(config.phrases.historyNotAddressed, {
          side,
        });
        add({
          rule: "historyNotAddressed",
          severity: "info",
          blockIndex: historyBlock?.blockIndex ?? 0,
          quote: quoteMatch ? quoteMatch[0] : "",
          params: { side },
          ...(answerBlock && lastSentence
            ? {
                fixes: [
                  {
                    label: "mention",
                    blockIndex: answerBlock.blockIndex,
                    quote: lastSentence,
                    replacement: `${lastSentence}${/[.!?]$/.test(lastSentence) ? "" : "."} ${phrase}`,
                    select: phrase,
                  },
                ],
              }
            : {}),
        });
      }
  }
  return issues.sort((one, other) => one.blockIndex - other.blockIndex);
};
