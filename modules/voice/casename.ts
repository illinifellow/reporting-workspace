/**
 * Opening a case by its patient's name, decided without the planner: "open <name>",
 * "open <name>'s case", "open the case of <name>" are read against the listed cases' patient names
 * (case-insensitive, a missing first or last name allowed, one slip per long word forgiven, a
 * misheard name taken for the one patient it is clearly closest to). One
 * fitting case is opened; several, or none close enough, make a refusal naming the candidates.
 */
import { phraseKey } from "@/modules/voice/grammar";

/** What a phrase opening a case by name comes to. */
export type CaseNameMatch =
  | { kind: "one"; caseId: string }
  | { kind: "many"; candidates: string[] }
  | { kind: "none"; candidates: string[] };

/** Words that open a case, the forms around the name, and words that are no part of a name. */
const OPEN_PHRASE =
  /^(?:please )?(?:open|pull up|load) (?:(the case (?:of|for)|case of) )?(.+?)(?:'s|s')?( case| study)?(?: please)?$/;
const NOT_NAME = new Set([
  "the",
  "patient",
  "case",
  "study",
  "mr",
  "mrs",
  "ms",
  "miss",
  "doctor",
  "dr",
]);

/** Candidates named in a refusal, at most. */
const CANDIDATES = 3;

/** Share of a name's letters a near miss may differ by to still be offered as a candidate. */
const NEAR = 0.4;

/** Share a misheard name may differ by and still open the patient it is closest to. */
const HEARD = 0.3;

/** How much closer that patient must be than the next one. */
const GAP = 0.15;

/**
 * Edit distance of two words.
 *
 * @param left - One.
 * @param right - The other.
 * @returns Insertions, deletions and substitutions turning one into the other.
 */
const distance = (left: string, right: string): number => {
  let previous = Array.from({ length: right.length + 1 }, (_, index) => index);
  for (let row = 1; row <= left.length; row += 1) {
    const current = [row];
    for (let column = 1; column <= right.length; column += 1)
      current[column] = Math.min(
        previous[column] + 1,
        current[column - 1] + 1,
        previous[column - 1] + (left[row - 1] === right[column - 1] ? 0 : 1),
      );
    previous = current;
  }
  return previous[right.length];
};

/**
 * Words of a name in the comparable form.
 *
 * @param text - A spoken or stored name ("Cruise, Tom", "tom cruise's").
 * @returns Its words without apostrophe endings and titles.
 */
const nameWords = (text: string): string[] =>
  phraseKey(text)
    .replace(/'s\b|'/g, "")
    .split(/[\s-]+/)
    .filter((word) => word && !NOT_NAME.has(word));

/**
 * Whether a said word names a word of the patient's name.
 *
 * @param said - The said word.
 * @param word - A word of the name.
 * @param slips - Whether a slip of one letter in a word of five or more letters is forgiven.
 * @returns Whether it fits.
 */
const fits = (said: string, word: string, slips: boolean): boolean =>
  said === word ||
  (slips && said.length >= 5 && word.length >= 5 && distance(said, word) <= 1);

/**
 * Reads a phrase opening a case by its patient's name.
 *
 * @param text - The phrase as heard.
 * @param cases - The listed cases: id and patient name.
 * @returns `null` when the phrase is not shaped "open <name>", or names nobody closely while saying
 *   no "case of" / "'s case" (another command's words, left to the rest of the fast path); else the
 *   one case whose patient fits every said word (exact first, then with slips, then the clearly
 *   closest misheard name), or the patients
 *   that fit equally (`many`), or the closest names (`none`, possibly empty).
 */
export const matchCaseName = (
  text: string,
  cases: readonly { id: string; name: string }[],
): CaseNameMatch | null => {
  const form = OPEN_PHRASE.exec(phraseKey(text));
  if (!form) return null;
  const said = nameWords(form[2]);
  if (!said.length) return null;
  const named = cases.map((row) => ({ ...row, words: nameWords(row.name) }));
  for (const slips of [false, true]) {
    const found = named.filter((row) =>
      said.every((word) => row.words.some((part) => fits(word, part, slips))),
    );
    if (found.length === 1) return { kind: "one", caseId: found[0].id };
    if (found.length > 1)
      return {
        kind: "many",
        candidates: found.slice(0, CANDIDATES).map((row) => row.name),
      };
  }
  const spoken = said.join(" ");
  const near = named
    .map((row) => ({
      ...row,
      closeness: Math.min(
        ...[row.words.join(" "), ...row.words].map(
          (heard) =>
            distance(spoken, heard) / Math.max(spoken.length, heard.length, 1),
        ),
      ),
    }))
    .filter((row) => row.closeness <= NEAR)
    .sort((left, right) => left.closeness - right.closeness);
  // A name misheard ("tom cruz") opens the one patient it is clearly closest to.
  const [best, next] = near;
  if (
    best &&
    best.closeness <= HEARD &&
    (!next || next.closeness - best.closeness >= GAP)
  )
    return { kind: "one", caseId: best.id };
  const candidates = near.slice(0, CANDIDATES).map((row) => row.name);
  return candidates.length || form[1] || form[3]
    ? { kind: "none", candidates }
    : null;
};
