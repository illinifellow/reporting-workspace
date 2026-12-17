/**
 * Deterministic stray-text check of the review: keyboard mashing and junk glued onto a word, found
 * without the model so the review never misses it. A token (a run of letters) is junk when it is
 * lower case (a capital first letter allowed), three letters or more, and one of:
 * - typed on the home row only (`asd`, `asasdasdasd`, `sdfg`) and not a word of {@link HOME_ROW_WORDS};
 * - without a vowel (`qwrt`, `xcvb`; `y` counts as a vowel);
 * - one chunk of up to four letters repeated (`lolo`, `dsds`);
 * - a straight run of neighbouring keys of one row (`qwe`, `jkl`, `zxc`, `poi`).
 * A paragraph that is one or two lower-case letters alone (`as`) is junk too. Upper-case abbreviations, levels (`L4-L5`), numbers and units never match. A paragraph made only of
 * junk becomes one `delete` of the whole paragraph (addressed by `blockIndex` when its text repeats);
 * junk glued to other text (`2020.asdsad`) becomes a `fix` removing it, when that place is unique.
 */
import type { ReviewSuggestion } from "@/server/assist/service";
import { textNodes } from "@/server/assist/sections";
import type { DocumentNode } from "@/server/report/document";

/** Keyboard rows, left to right. */
const ROWS = ["qwertyuiop", "asdfghjkl", "zxcvbnm"];

/** Words typed on the home row only, which are not junk. */
const HOME_ROW_WORDS = new Set(
  "add adds ads ash ask asks dad dash fad fall falls flag flags flak flash flask gag gal gall gas gash glass had half hall has hash lad lag lash lass sad saga sag salad sash shad shall slash alas alfalfa".split(
    " ",
  ),
);

/** Problem sentences. */
const PROBLEMS = {
  paragraph: "Stray text with no meaning: keyboard mashing left in the report.",
  glued:
    "Stray letters glued onto the text: keyboard mashing left in the report.",
};

/**
 * Whether a token is a straight run of neighbouring keys of one keyboard row.
 *
 * @param token - Lower-case letters.
 * @returns True for runs like `qwe`, `lkj`.
 */
const isKeyRun = (token: string): boolean =>
  ROWS.some(
    (row) => row.includes(token) || [...row].reverse().join("").includes(token),
  );

/**
 * Whether a token is keyboard junk.
 *
 * @param word - A run of letters.
 * @returns True for junk (see the file comment).
 */
export const isJunkToken = (word: string): boolean => {
  if (word.length < 3 || !/^[A-Za-z]?[a-z]+$/.test(word)) return false;
  const token = word.toLowerCase();
  if (/^[asdfghjkl]+$/.test(token) && !HOME_ROW_WORDS.has(token)) return true;
  if (!/[aeiouy]/.test(token)) return true;
  if (/^([a-z]{1,4})\1+$/.test(token)) return true;
  return isKeyRun(token);
};

/**
 * Whether a paragraph's text is stray text: one or two lower-case letters alone, or only junk
 * tokens, with no digit.
 *
 * @param text - The paragraph's text.
 * @returns True when the stray-text check treats the whole paragraph as junk.
 */
export const isStrayParagraph = (text: string): boolean => {
  const words = text.match(/[A-Za-z]+/g) ?? [];
  if (!words.length || /\d/.test(text)) return false;
  return /^\s*[a-z]{1,2}\s*$/.test(text) || words.every(isJunkToken);
};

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
 * Finds stray text in a report.
 *
 * @param document - Report document.
 * @param plainText - Its plain text.
 * @returns `delete` suggestions for junk paragraphs and `fix` suggestions removing glued junk.
 */
export const straySuggestions = (
  document: DocumentNode,
  plainText: string,
): ReviewSuggestion[] => {
  const suggestions: ReviewSuggestion[] = [];
  const texts = textNodes(document);
  const blocks = document.content ?? [];
  const once = (quote: string): boolean =>
    occurrences(plainText, quote) === 1 &&
    texts.reduce((total, text) => total + occurrences(text, quote), 0) === 1;
  blocks.forEach((block, blockIndex) => {
    if (block.type !== "paragraph") return;
    const text = textNodes(block).join("");
    if (!(text.match(/[A-Za-z]+/g) ?? []).length) return;
    if (isStrayParagraph(text)) {
      const quote = text.trim();
      suggestions.push(
        once(quote)
          ? {
              kind: "delete",
              quote,
              problem: PROBLEMS.paragraph,
              replacement: "",
            }
          : {
              kind: "delete",
              quote,
              problem: PROBLEMS.paragraph,
              replacement: "",
              blockIndex,
            },
      );
      return;
    }
    for (const chunk of text.split(/\s+/)) {
      const junk = (chunk.match(/[A-Za-z]+/g) ?? []).filter(isJunkToken);
      if (!junk.length) continue;
      const kept = junk
        .reduce((rest, token) => rest.replace(token, ""), chunk)
        .trim();
      // A whole junk word between real ones goes with the space before it.
      const quote = kept ? chunk : ` ${chunk}`;
      if (!once(quote)) continue;
      suggestions.push(
        kept
          ? { kind: "fix", quote, problem: PROBLEMS.glued, replacement: kept }
          : { kind: "delete", quote, problem: PROBLEMS.glued, replacement: "" },
      );
    }
  });
  return suggestions;
};
