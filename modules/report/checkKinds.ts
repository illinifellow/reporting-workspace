/**
 * What a card of the Checks panel is about: its kind (typo, stray text, side, missing section…)
 * from `checkKinds.yaml`, and where in the report it points (section and level), so the card's head
 * line names both before the reader reads the explanation. Pure code.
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
}

/** The config. */
export const CHECK_KINDS_CONFIG = rawConfig as CheckKindsConfig;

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
