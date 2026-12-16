/**
 * What the read fact of a sign counts in report documents (ProseMirror JSON): the words of a
 * document, how many words of the prefilled draft survive in the signed report, and the spine
 * levels the signed report describes with a finding. Pure: no database, no config reads beyond the
 * rules passed in.
 */

/** A ProseMirror node as stored. */
interface DocumentNodeLike {
  type?: string;
  text?: string;
  content?: DocumentNodeLike[];
}

/** One top-level block: its type and its plain text. */
interface Block {
  type: string;
  text: string;
}

/** How a finding level is recognised (`stats.findings` in the server config). */
export interface FindingRules {
  /** Heading text of the section the levels are counted in (compared case-insensitively). */
  section: string;
  /** Regular expression of a level label; its two groups are the upper and lower vertebra. */
  levelPattern: string;
  /** Regular expression of words that mark a paragraph as describing a normal level. */
  normalPattern: string;
}

/**
 * Plain text of a node and its descendants.
 *
 * @param node - Any node.
 * @returns Text of its text nodes, joined by spaces.
 */
const textOf = (node: DocumentNodeLike): string =>
  node.text ?? (node.content ?? []).map(textOf).join(" ");

/**
 * Top-level blocks of a document.
 *
 * @param document - Stored document; anything without `content` yields none.
 * @returns Blocks in order.
 */
const blocksOf = (document: unknown): Block[] =>
  ((document as DocumentNodeLike | null)?.content ?? []).map((node) => ({
    type: node.type ?? "",
    text: textOf(node),
  }));

/**
 * Words of a document, in order.
 *
 * @param document - Stored document (`null` yields none).
 * @returns Lower-cased words, punctuation kept inside words.
 */
export const documentWords = (document: unknown): string[] =>
  blocksOf(document)
    .flatMap((block) => block.text.toLowerCase().split(/\s+/))
    .filter(Boolean);

/**
 * Length of the longest common subsequence of two word lists: the draft words kept in order.
 *
 * @param draft - Words of the prefilled draft.
 * @param signed - Words of the signed report.
 * @returns Kept words, 0 … `draft.length`.
 */
export const keptWordCount = (draft: string[], signed: string[]): number => {
  let previous = new Array<number>(signed.length + 1).fill(0);
  for (const word of draft) {
    const row = new Array<number>(signed.length + 1).fill(0);
    signed.forEach((candidate, index) => {
      row[index + 1] =
        candidate === word
          ? previous[index] + 1
          : Math.max(previous[index + 1], row[index]);
    });
    previous = row;
  }
  return previous[signed.length];
};

/**
 * Spine levels with a finding: distinct level labels in the paragraphs of the findings section
 * whose text does not read as normal.
 *
 * @param document - Signed document.
 * @param rules - Section name and patterns.
 * @returns Number of distinct levels (e.g. `L4-L5` and `L4–L5` count once).
 */
export const findingLevelCount = (
  document: unknown,
  rules: FindingRules,
): number => {
  const normal = new RegExp(rules.normalPattern, "i");
  const levels = new Set<string>();
  let inSection = false;
  for (const block of blocksOf(document)) {
    if (block.type === "heading") {
      inSection =
        block.text.trim().toLowerCase() === rules.section.toLowerCase();
      continue;
    }
    if (!inSection || normal.test(block.text)) continue;
    for (const match of block.text.matchAll(
      new RegExp(rules.levelPattern, "gi"),
    ))
      levels.add(`${match[1]}-${match[2]}`.toUpperCase());
  }
  return levels.size;
};
