/**
 * What a card of the Checks panel is about: its kind (typo, stray text, side, missing section…)
 * from `checkKinds.yaml`, and where in the report it points (section and level), so the card's head
 * line names both before the reader reads the explanation; the kind's colour, shared by the card's
 * glyph and the check's mark in the text; and that mark's line, by the edit the check proposes
 * (`fixable` for a concrete replacement or deletion, `warning` for a place to look at). Pure code.
 */
import rawConfig from "@/modules/report/checkKinds.yaml";
import type { DocumentNode } from "@/modules/report/schema";

/** A kind of check card. */
export type CheckKind =
  | "typo"
  | "stray"
  | "wording"
  | "remark"
  | "side"
  | "contradiction"
  | "terminology"
  | "missing"
  | "image";

/** Shape of `checkKinds.yaml`. */
interface CheckKindsConfig {
  assist: Record<"fix" | "delete" | "remark", CheckKind>;
  rules: { kind: CheckKind; words: string[] }[];
  laterality: CheckKind;
  signCheck: CheckKind;
  warning: CheckKind;
  colors: Record<CheckKind, string>;
}

/** The config. */
export const CHECK_KINDS_CONFIG = rawConfig as CheckKindsConfig;

/** Highlight kinds (`config.yaml` → `highlights`) of a check's mark in the text. */
export const CHECK_HIGHLIGHTS = ["fixable", "warning"] as const;

/** The highlight kind of a check's mark: `fixable` (a concrete edit) or `warning` (none). */
export type CheckHighlight = (typeof CHECK_HIGHLIGHTS)[number];

/** How a check is marked in the text: the line by its edit, the colour by its kind. */
export interface CheckMark {
  highlight: CheckHighlight;
  /** CSS colour of the kind (`checkKinds.yaml` → `colors`). */
  color: string;
}

/**
 * The colour of a kind.
 *
 * @param kind - The kind.
 * @returns Its CSS colour.
 * @throws Error for a kind with no colour in the config.
 */
export const colorOfKind = (kind: CheckKind): string => {
  const color = CHECK_KINDS_CONFIG.colors[kind];
  if (!color) throw new Error(`No colour for check kind "${kind}"`);
  return color;
};

/**
 * The mark of an AI suggestion.
 *
 * @param suggestion - Its edit kind and its explanation without the leading place.
 * @returns `fixable` for a `fix` or `delete`, `warning` for a `remark`, in the colour of
 *   {@link suggestionKindOf}.
 */
export const suggestionMarkOf = (suggestion: {
  kind: "fix" | "delete" | "remark";
  explanation: string;
}): CheckMark => ({
  highlight: suggestion.kind === "remark" ? "warning" : "fixable",
  color: colorOfKind(suggestionKindOf(suggestion.kind, suggestion.explanation)),
});

/**
 * The mark of a laterality remark.
 *
 * @param issue - Its proposed fixes (one clear replacement, two choices, or none).
 * @returns `fixable` when it proposes any replacement, `warning` for an advisory with none, in the
 *   side's colour.
 */
export const lateralityMarkOf = (issue: { fixes?: unknown[] }): CheckMark => ({
  highlight: issue.fixes?.length ? "fixable" : "warning",
  color: colorOfKind(CHECK_KINDS_CONFIG.laterality),
});

/**
 * The kind of an AI suggestion.
 *
 * @param kind - The suggestion's edit kind.
 * @param explanation - Its explanation.
 * @returns A `fix` or `remark` whose explanation names a rule's word takes that rule's kind (the
 *   first match); otherwise, and for every `delete`, the kind of its edit.
 */
export const suggestionKindOf = (
  kind: "fix" | "delete" | "remark",
  explanation: string,
): CheckKind => {
  if (kind === "delete") return CHECK_KINDS_CONFIG.assist.delete;
  const text = explanation.toLowerCase();
  const rule = CHECK_KINDS_CONFIG.rules.find((candidate) =>
    candidate.words.some((word) => new RegExp(`(^|[^a-z])${word}`).test(text)),
  );
  return rule?.kind ?? CHECK_KINDS_CONFIG.assist[kind];
};

/** Separator of the place's parts ("Findings · C2-3"). */
const PLACE_SEPARATOR = " · ";

/**
 * Splits an AI explanation that opens with its place ("Findings, C2-3: the rest").
 *
 * @param problem - The explanation as the review gave it.
 * @returns `where` ("Findings · C2-3") and the rest; `where` is `null` and the rest the whole text
 *   when it opens with no short place before a colon.
 */
export const splitPlace = (
  problem: string,
): { where: string | null; text: string } => {
  const match = /^([^:.!?\n]{1,48}):\s+([\s\S]+)$/.exec(problem.trim());
  if (!match) return { where: null, text: problem.trim() };
  const where = match[1]
    .split(/\s*,\s*/)
    .filter(Boolean)
    .join(PLACE_SEPARATOR);
  return { where, text: match[2] };
};

/**
 * Plain text of a node.
 *
 * @param node - A document node.
 * @returns Its text.
 */
const textOf = (node: DocumentNode): string =>
  node.text ?? (node.content ?? []).map(textOf).join("");

/**
 * The section a top-level block belongs to.
 *
 * @param document - The report.
 * @param blockIndex - Index of the block.
 * @returns The text of the nearest heading at or before it, or `null` before the first heading.
 */
export const sectionOf = (
  document: DocumentNode | null | undefined,
  blockIndex: number,
): string | null => {
  const blocks = document?.content ?? [];
  for (
    let index = Math.min(blockIndex, blocks.length - 1);
    index >= 0;
    index -= 1
  )
    if (blocks[index].type === "heading")
      return textOf(blocks[index]).trim() || null;
  return null;
};
