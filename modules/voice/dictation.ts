/**
 * Dictation normaliser: what the recogniser heard, turned into report text.
 *
 * Spoken punctuation becomes the mark ("period" → "."), spoken breaks become line and paragraph
 * breaks, spine levels said as letters and numbers become their written form ("L four five" →
 * "L4–L5", "L five S one" → "L5–S1"), a sentence starts with a capital, and the text joins the
 * report's text before the caret with one space. The report's Latin-only filter is applied to every
 * word first, so a refused word is dropped whole and the text that reaches the editor is text the
 * editor accepts. Every word list comes from
 * `grammar.yaml`.
 */
import { filterLatin } from "@/modules/report/schema";
import { phraseKey, VOICE_GRAMMAR } from "@/modules/voice/grammar";

/** One piece of normalised dictation. */
type Piece =
  | { kind: "word"; text: string }
  | { kind: "mark"; text: string }
  | { kind: "break"; text: "\n" | "\n\n" };

/** Longest spoken punctuation or break, in words. */
const LONGEST_PHRASE = Math.max(
  ...[
    ...Object.keys(VOICE_GRAMMAR.punctuation),
    ...Object.keys(VOICE_GRAMMAR.breaks),
  ].map((phrase) => phrase.split(" ").length),
);

const LEVEL_LETTERS = new Set(VOICE_GRAMMAR.levelLetters);

/**
 * Reads a number token: digits or a number word.
 *
 * @param token - One word.
 * @returns The number, or `null`.
 */
const numberOf = (token: string | undefined): number | null => {
  if (!token) return null;
  const key = token.toLowerCase();
  if (/^\d{1,2}$/.test(key)) return Number(key);
  return VOICE_GRAMMAR.numbers[key] ?? null;
};

/**
 * Splits glued level tokens ("l4" → "l", "4"; "4-5" → "4", "5"; "l4-l5" → "l", "4", "l", "5").
 *
 * @param tokens - Words as heard.
 * @returns The words with level parts apart.
 */
const splitLevelTokens = (tokens: string[]): string[] =>
  tokens.flatMap((token) =>
    /^[a-z]?\d{1,2}([-–][a-z]?\d{1,2})?$/i.test(token) &&
    (/^\d/.test(token) || LEVEL_LETTERS.has(token[0].toLowerCase()))
      ? (token.match(/[a-z]|\d{1,2}/gi) ?? [token])
      : [token],
  );

/**
 * Reads a spine level or span starting at a token.
 *
 * @param tokens - Words.
 * @param index - Where to start.
 * @returns The written level and how many tokens it used, or `null` when none starts here.
 */
const levelAt = (
  tokens: string[],
  index: number,
): { text: string; used: number } | null => {
  const letter = tokens[index]?.toLowerCase();
  const first = numberOf(tokens[index + 1]);
  if (!letter || !LEVEL_LETTERS.has(letter) || first === null) return null;
  const upper = letter.toUpperCase();
  const joiner = VOICE_GRAMMAR.levelJoiner;
  const second = numberOf(tokens[index + 2]);
  if (second !== null)
    return { text: `${upper}${first}${joiner}${upper}${second}`, used: 3 };
  const nextLetter = tokens[index + 2]?.toLowerCase();
  const nextNumber = numberOf(tokens[index + 3]);
  if (nextLetter && LEVEL_LETTERS.has(nextLetter) && nextNumber !== null)
    return {
      text: `${upper}${first}${joiner}${nextLetter.toUpperCase()}${nextNumber}`,
      used: 4,
    };
  return { text: `${upper}${first}`, used: 2 };
};

/**
 * Reads spoken punctuation or a break starting at a token, longest phrase first.
 *
 * @param tokens - Words.
 * @param index - Where to start.
 * @returns The piece and how many tokens it used, or `null`.
 */
const spokenAt = (
  tokens: string[],
  index: number,
): { piece: Piece; used: number } | null => {
  for (let length = LONGEST_PHRASE; length > 0; length -= 1) {
    const key = phraseKey(tokens.slice(index, index + length).join(" "));
    if (tokens.length - index < length) continue;
    const mark = VOICE_GRAMMAR.punctuation[key];
    if (mark) return { piece: { kind: "mark", text: mark }, used: length };
    const kind = VOICE_GRAMMAR.breaks[key];
    if (kind)
      return {
        piece: { kind: "break", text: kind === "line" ? "\n" : "\n\n" },
        used: length,
      };
  }
  return null;
};

/** Marks after which the next word starts a sentence. */
const SENTENCE_END = /[.?!]\s*$/;

/**
 * Capitalises the first letter of a word.
 *
 * @param word - A word.
 * @returns The word with an upper-case first letter.
 */
const capitalise = (word: string): string =>
  word.charAt(0).toUpperCase() + word.slice(1);

/**
 * Turns heard speech into report text that continues the text before the caret.
 *
 * @param heard - The recogniser's final text.
 * @param before - The text of the caret's paragraph before the caret ("" at its start).
 * @returns The text to insert: `\n` is a line break, `\n\n` a new paragraph; "" when nothing is
 *   left (only refused characters).
 */
export const normaliseDictation = (heard: string, before: string): string => {
  const tokens = splitLevelTokens(
    heard
      .trim()
      .split(/\s+/)
      .map((token) => filterLatin(token).text)
      .filter(Boolean),
  );
  const pieces: Piece[] = [];
  for (let index = 0; index < tokens.length;) {
    const spoken = spokenAt(tokens, index);
    if (spoken) {
      pieces.push(spoken.piece);
      index += spoken.used;
      continue;
    }
    const level = levelAt(tokens, index);
    if (level) {
      pieces.push({ kind: "word", text: level.text });
      index += level.used;
      continue;
    }
    pieces.push({ kind: "word", text: tokens[index] });
    index += 1;
  }
  let text = "";
  let sentenceStart = before.trim() === "" || SENTENCE_END.test(before);
  for (const piece of pieces) {
    if (piece.kind === "break") {
      text = text.trimEnd() + piece.text;
      sentenceStart = true;
      continue;
    }
    if (piece.kind === "mark") {
      text = text.trimEnd() + piece.text;
      sentenceStart = SENTENCE_END.test(piece.text);
      continue;
    }
    const word = sentenceStart ? capitalise(piece.text) : piece.text;
    const needsSpace = text !== "" && !/[\s(]$/.test(text);
    text += (needsSpace ? " " : "") + word;
    sentenceStart = false;
  }
  if (
    text &&
    before !== "" &&
    !/\s$/.test(before) &&
    /^[\p{L}\p{N}(]/u.test(text)
  )
    text = ` ${text}`;
  return text;
};
