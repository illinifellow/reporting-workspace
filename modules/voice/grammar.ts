/**
 * The fast, deterministic path of voice: control phrases, spoken edits of the report text and
 * command phrases, matched without the language model.
 *
 * Phrases come from `grammar.yaml`. Matching is exact on the whole utterance after it is lower-cased
 * and stripped of punctuation. Command phrases with arguments, series and slips are matched by
 * `matcher.ts` over the same config; what neither knows goes to the planner.
 */
import { z } from "zod";
import { parseConfig } from "@/config";
import rawGrammar from "@/modules/voice/grammar.yaml";

const PHRASES = z.array(z.string().min(1)).min(1);

/** Validated `grammar.yaml`. */
export const VOICE_GRAMMAR = parseConfig(
  z
    .object({
      control: z
        .object({
          stopListening: PHRASES,
          cancel: PHRASES,
          undo: PHRASES,
          scratchThat: PHRASES,
          commandMode: PHRASES,
          dictationMode: PHRASES,
        })
        .strict(),
      edits: z
        .object({
          newLine: PHRASES,
          newParagraph: PHRASES,
          deleteLastSentence: PHRASES,
          deleteSelection: PHRASES,
          replace: PHRASES,
          selectAndDelete: PHRASES,
          select: PHRASES,
        })
        .strict(),
      answers: z.object({ yes: PHRASES, no: PHRASES }).strict(),
      selfCorrection: PHRASES,
      clickVerbs: PHRASES,
      controlWords: PHRASES,
      plainWords: PHRASES,
      actionWords: PHRASES,
      pointing: z.record(
        z.string().min(1),
        z
          .object({
            verbs: PHRASES,
            roles: PHRASES.optional(),
            states: PHRASES.optional(),
            action: z.enum(["activate", "focus"]),
          })
          .strict(),
      ),
      fieldWords: PHRASES,
      meaning: z
        .object({
          extraWords: z.number().int().nonnegative(),
          synonyms: z.record(z.string().min(1), PHRASES),
        })
        .strict(),
      glyphs: z.record(z.string().min(1), z.string().min(1)),
      ordinals: z.record(z.string().min(1), z.number().int().positive()),
      fillers: z.object({ leading: PHRASES, trailing: PHRASES }).strict(),
      separators: PHRASES,
      corrections: z.record(z.string().min(1), z.string().min(1)),
      values: z.record(z.string().min(1), z.record(z.string().min(1), PHRASES)),
      examples: z.record(z.string().min(1), z.string().min(1)),
      commands: z.record(
        z.string().min(1),
        z
          .array(
            z.union([
              z.string().min(1),
              z
                .object({
                  say: z.string().min(1),
                  args: z.record(z.string(), z.unknown()),
                })
                .strict(),
            ]),
          )
          .min(1),
      ),
      punctuation: z.record(z.string().min(1), z.string().min(1)),
      breaks: z.record(z.string().min(1), z.enum(["line", "paragraph"])),
      levelLetters: z.array(z.string().length(1)).min(1),
      levelJoiner: z.string().min(1),
      numbers: z.record(z.string().min(1), z.number().int().positive()),
      multipliers: z.record(z.string().min(1), z.number().int().positive()),
    })
    .strict(),
  rawGrammar,
  "modules/voice/grammar.yaml",
);

/** A control phrase's meaning. */
export type ControlIntent = keyof typeof VOICE_GRAMMAR.control;

/** A spoken edit of the report text. */
export type EditIntent =
  | { kind: "newLine" }
  | { kind: "newParagraph" }
  | { kind: "deleteLastSentence" }
  | { kind: "deleteSelection" }
  | { kind: "replace"; quote: string; with: string }
  | { kind: "select"; quote: string }
  | { kind: "selectAndDelete"; quote: string };

/**
 * The form phrases are compared in: lower case, punctuation dropped, single spaces.
 *
 * @param text - Any text.
 * @returns The comparable form (`"Sign the report."` → `"sign the report"`).
 */
export const phraseKey = (text: string): string =>
  text
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s'-]+/gu, " ")
    .replace(/\s+/g, " ")
    .trim();

/**
 * Finds the control phrase an utterance is.
 *
 * @param text - The utterance.
 * @returns The intent, or `null` when the utterance is not a control phrase.
 */
export const matchControl = (text: string): ControlIntent | null => {
  const key = phraseKey(text);
  const entry = Object.entries(VOICE_GRAMMAR.control).find(([, phrases]) =>
    phrases.some((phrase) => phraseKey(phrase) === key),
  );
  return entry ? (entry[0] as ControlIntent) : null;
};

/**
 * Turns a phrase template into a matcher: `{name}` captures one or more words.
 *
 * @param template - `"replace {quote} with {with}"`.
 * @returns A regular expression over {@link phraseKey} forms with named groups.
 */
export const templatePattern = (template: string): RegExp =>
  new RegExp(
    `^${phraseKey(template.replace(/\{(\w+)\}/g, " slot$1slot "))
      .split(" ")
      .map((word) => {
        const slot = /^slot(\w+)slot$/.exec(word);
        return slot
          ? `(?<${slot[1]}>.+?)`
          : word.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      })
      .join(" ")}$`,
  );

/**
 * Finds the words of a captured slot in the utterance as it was said (its own case), so a quote
 * can be looked for in the report.
 *
 * @param said - The utterance.
 * @param captured - The slot's words in {@link phraseKey} form.
 * @returns The same words as said, punctuation inside kept; the captured form when not found.
 */
export const asSaid = (said: string, captured: string): string => {
  const words = captured.split(" ");
  const pattern = new RegExp(
    words
      .map((word) => word.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"))
      .join("[^\\p{L}\\p{N}]+"),
    "iu",
  );
  return pattern.exec(said)?.[0] ?? captured;
};

/** Edits with captures, in the order they are tried. */
const PATTERN_EDITS = ["replace", "selectAndDelete", "select"] as const;

/** Edits said as fixed phrases. */
const FIXED_EDITS = [
  "newLine",
  "newParagraph",
  "deleteLastSentence",
  "deleteSelection",
] as const;

/**
 * Finds the spoken edit an utterance is.
 *
 * @param text - The utterance.
 * @returns The edit, with quotes as said; `null` when the utterance is no edit.
 */
export const matchEdit = (text: string): EditIntent | null => {
  const key = phraseKey(text);
  for (const kind of FIXED_EDITS)
    if (VOICE_GRAMMAR.edits[kind].some((phrase) => phraseKey(phrase) === key))
      return { kind };
  for (const kind of PATTERN_EDITS)
    for (const template of VOICE_GRAMMAR.edits[kind]) {
      const groups = templatePattern(template).exec(key)?.groups;
      if (!groups?.quote) continue;
      const quote = asSaid(text, groups.quote);
      return kind === "replace"
        ? { kind, quote, with: asSaid(text, groups.with ?? "") }
        : { kind, quote };
    }
  return null;
};

/**
 * Finds the choice of a question an utterance picks: by position ("the second one") or by the
 * choice's own words, said whole or contained in what was said.
 *
 * @param text - The utterance.
 * @param labels - The choices' labels, in order.
 * @param confirm - Whether the question is a confirmation: a yes (`answers.yes`) picks the first
 *   choice, a no the second. Default false.
 * @returns The choice's index, or `-1` when the utterance picks none.
 */
export const matchChoice = (
  text: string,
  labels: readonly string[],
  confirm = false,
): number => {
  const key = phraseKey(text);
  if (confirm) {
    const said = (answer: "yes" | "no") =>
      VOICE_GRAMMAR.answers[answer].some((phrase) => phraseKey(phrase) === key);
    if (said("yes")) return 0;
    if (said("no")) return 1;
  }
  const position = VOICE_GRAMMAR.ordinals[key];
  if (position !== undefined)
    return position <= labels.length ? position - 1 : -1;
  const keys = labels.map(phraseKey);
  const exact = keys.indexOf(key);
  if (exact >= 0) return exact;
  const containing = keys
    .map((label, index) => ({
      index,
      hit: label && (key.includes(label) || label.includes(key)),
    }))
    .filter(({ hit }) => hit);
  return containing.length === 1 ? containing[0].index : -1;
};
