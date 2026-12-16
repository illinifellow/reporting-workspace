/**
 * Sign checks: the rules a report must pass before it is signed, shared by the server and the editor.
 *
 * Ported from the report text validation of the clinical reporting backend this product follows,
 * keeping the rules that apply to one free-text report: the indication (History) section exists and
 * holds text, the impression (Conclusion) section exists and holds text. Its third rule, no Cyrillic
 * text, is enforced on every save here (422 NON_LATIN_TEXT), so a stored version cannot break it.
 * The rules read the document's structure (heading sections) instead of `HEADER:` lines. Titles,
 * levels and descriptions live in `config.yaml`. Pure code: no server or browser APIs.
 */
import { z } from "zod";
import { parseConfig } from "@/config";
import rawConfig from "@/modules/signcheck/config.yaml";

/** Issue codes of a failed sign check. */
export const SIGN_CHECK_CODES = [
  "INDICATION_MISSING",
  "INDICATION_EMPTY",
  "IMPRESSION_MISSING",
  "IMPRESSION_EMPTY",
] as const;

/** One issue code. */
export type SignCheckCode = (typeof SIGN_CHECK_CODES)[number];

/** Validated `config.yaml`. */
export const SIGN_CHECK_CONFIG = parseConfig(
  z
    .object({
      sectionLevels: z.array(z.number().int().min(1).max(6)).min(1),
      rules: z
        .array(
          z
            .object({ code: z.enum(SIGN_CHECK_CODES), description: z.string() })
            .strict(),
        )
        .length(SIGN_CHECK_CODES.length),
      indicationTitles: z.array(z.string().min(1)).min(1),
      impressionTitles: z.array(z.string().min(1)).min(1),
    })
    .strict(),
  rawConfig,
  "modules/signcheck/config.yaml",
);

/** The document shape the checks read (a ProseMirror JSON node). */
export interface SignCheckNode {
  type: string;
  attrs?: Record<string, unknown>;
  content?: SignCheckNode[];
  text?: string;
}

/** One broken rule. */
export interface SignCheckIssue {
  code: SignCheckCode;
  description: string;
  /** Index of the section heading among the document's top-level nodes, or `null` when missing. */
  blockIndex: number | null;
}

/** A section: its heading's top-level index, title and the text of its body. */
interface Section {
  blockIndex: number;
  title: string;
  bodyText: string;
}

/**
 * All text under a node.
 *
 * @param node - A node.
 * @returns Its text, captions and lists included.
 */
const textOf = (node: SignCheckNode): string =>
  node.type === "text"
    ? (node.text ?? "")
    : (node.content ?? []).map(textOf).join(" ");

/**
 * Normalises a section title for matching.
 *
 * @param title - Heading text.
 * @returns Lower-case title without a trailing colon and outer spaces.
 */
const normaliseTitle = (title: string): string =>
  title.trim().replace(/:$/, "").trim().toLowerCase();

/**
 * Splits a document into sections at the configured heading levels.
 *
 * @param document - The document; anything else yields no sections.
 * @returns Sections in order; body text includes sub-headings' parts but not their titles.
 */
const splitSections = (document: SignCheckNode): Section[] => {
  const sections: Section[] = [];
  (document.content ?? []).forEach((node, blockIndex) => {
    const level = Number(node.attrs?.level);
    if (
      node.type === "heading" &&
      SIGN_CHECK_CONFIG.sectionLevels.includes(level)
    ) {
      sections.push({ blockIndex, title: textOf(node), bodyText: "" });
      return;
    }
    const current = sections[sections.length - 1];
    if (current && node.type !== "heading")
      current.bodyText += ` ${textOf(node)}`;
  });
  return sections;
};

/**
 * Description of a rule from the config.
 *
 * @param code - Rule code.
 * @returns Its description.
 */
const describe = (code: SignCheckCode): string =>
  SIGN_CHECK_CONFIG.rules.find((rule) => rule.code === code)?.description ??
  code;

/**
 * Checks one required section.
 *
 * @param sections - The document's sections.
 * @param titles - Titles that count as this section.
 * @param missing - Code when absent.
 * @param empty - Code when present without text.
 * @returns Zero or one issue; the last matching section is the one checked.
 */
const checkSection = (
  sections: Section[],
  titles: string[],
  missing: SignCheckCode,
  empty: SignCheckCode,
): SignCheckIssue[] => {
  const accepted = new Set(titles.map(normaliseTitle));
  const matches = sections.filter((section) =>
    accepted.has(normaliseTitle(section.title)),
  );
  const section = matches[matches.length - 1];
  if (!section)
    return [
      { code: missing, description: describe(missing), blockIndex: null },
    ];
  if (!section.bodyText.trim())
    return [
      {
        code: empty,
        description: describe(empty),
        blockIndex: section.blockIndex,
      },
    ];
  return [];
};

/**
 * Runs every sign check on a document.
 *
 * @param document - The report document (ProseMirror JSON).
 * @returns Issues in rule order; empty when the report may be signed.
 */
export const runSignChecks = (document: SignCheckNode): SignCheckIssue[] => {
  const sections = splitSections(document);
  return [
    ...checkSection(
      sections,
      SIGN_CHECK_CONFIG.indicationTitles,
      "INDICATION_MISSING",
      "INDICATION_EMPTY",
    ),
    ...checkSection(
      sections,
      SIGN_CHECK_CONFIG.impressionTitles,
      "IMPRESSION_MISSING",
      "IMPRESSION_EMPTY",
    ),
  ];
};
