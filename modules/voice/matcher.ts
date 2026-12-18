/**
 * The local command matcher: what a spoken command means, found without the network when its
 * words fit a phrase of `grammar.yaml` (`commands`), or a command's own title or short name.
 *
 * A phrase is matched after the utterance is put in one form: lower case, no punctuation, slips of
 * recognition fixed word by word (`corrections`), filler words at the start and the end dropped
 * (`fillers`). A phrase's `{name}` captures the argument of that name, read by its schema: its
 * spoken words (`values`), an enum value as said, a number (digits or words, a percent for a
 * share), a listed case by its patient's name, or text. A phrase with no arguments also matches a
 * near miss (a recognition slip the corrections do not know), when the two differ by little.
 *
 * A series ("open the next case, show the axial T2 and go to slice 12") is split at its joiners
 * (`separators`, commas); clauses are matched in order, two or more joined again when one alone
 * fits nothing, and the matching stops at the first clause nothing fits: the steps found so far run
 * at once, and the rest of the words go to the planner, which then sees the state those steps made.
 */
import { asSaid, phraseKey, VOICE_GRAMMAR } from "@/modules/voice/grammar";

/** A JSON schema of one argument, as far as the matcher reads it. */
export interface ArgSchema {
  type?: string | string[];
  enum?: unknown[];
  minimum?: number;
  maximum?: number;
  anyOf?: ArgSchema[];
}

/** A JSON schema of a command's arguments. */
export interface ArgsSchema {
  properties?: Record<string, ArgSchema>;
  anyOf?: ArgsSchema[];
}

/** One matched step. */
export interface MatchedStep {
  commandId: string;
  args?: Record<string, unknown>;
}

/** What the matcher found in an utterance. */
export interface SeriesMatch {
  /** The steps of the clauses matched from the start, in order. */
  steps: MatchedStep[];
  /** The words after them that nothing matched, as said; empty when everything matched. */
  rest: string;
}

/** What the matcher needs of the workstation. */
export interface MatchSources {
  /**
   * The argument schema of a command (narrowed to what exists now), `null` for a command without
   * arguments, `undefined` for a command voice does not offer now.
   */
  schemaOf: (commandId: string) => ArgsSchema | null | undefined;
  /** Phrases of commands besides the grammar's: titles and short names, by command id. */
  names: Readonly<Record<string, readonly string[]>>;
  /** The listed cases, for `{caseId}`: id and patient name. */
  cases: readonly { id: string; name: string }[];
  /**
   * The controls on screen (the screen map), read only when a phrase points at one by its name;
   * absent where there is no screen.
   */
  controls?: () => readonly ScreenControl[];
}

/** A control of the screen map, as far as the matcher reads it. */
export interface ScreenControl {
  /** `<area>/<role>/<name>`. */
  id: string;
  /** The command it runs, with its arguments, when it is marked with one. */
  command?: string;
  args?: Record<string, unknown>;
  /** Its states (`expanded`, `selected`). */
  state?: readonly string[];
}

/** A compiled phrase. */
interface Phrase {
  commandId: string;
  pattern: RegExp;
  /** Slot names in order. */
  slots: string[];
  /** Arguments the phrase fixes. */
  fixed: Record<string, unknown>;
  /** Literal words, for specificity. */
  literal: number;
  /** The phrase's own key, for near misses of slot-free phrases. */
  key: string;
}

/** Joiners, longest first, as patterns over the matched form. */
const SEPARATORS = [...VOICE_GRAMMAR.separators]
  .map(phraseKey)
  .sort((left, right) => right.length - left.length);

/** Leading and trailing fillers, longest first. */
const LEADING = [...VOICE_GRAMMAR.fillers.leading]
  .map(phraseKey)
  .sort((left, right) => right.length - left.length);
const TRAILING = [...VOICE_GRAMMAR.fillers.trailing]
  .map(phraseKey)
  .sort((left, right) => right.length - left.length);

/** Corrections of one word, keyed by the heard word. */
const CORRECTIONS = new Map(
  Object.entries(VOICE_GRAMMAR.corrections)
    .map(([heard, meant]) => [phraseKey(heard), phraseKey(meant)] as const)
    .filter(([heard]) => !heard.includes(" ")),
);

/** Corrections of several words, longest first. */
const PHRASE_CORRECTIONS = Object.entries(VOICE_GRAMMAR.corrections)
  .map(([heard, meant]) => [phraseKey(heard), phraseKey(meant)] as const)
  .filter(([heard]) => heard.includes(" "))
  .sort((left, right) => right[0].length - left[0].length);

/**
 * @param text - What was said.
 * @returns {@link phraseKey} with the slips of recognition corrected, fillers kept.
 */
const correctedForm = (text: string): string => {
  let key = ` ${phraseKey(text)} `;
  for (const [heard, meant] of PHRASE_CORRECTIONS)
    key = key.replaceAll(` ${heard} `, ` ${meant} `);
  return key
    .trim()
    .split(" ")
    .map((word) => CORRECTIONS.get(word) ?? word)
    .join(" ");
};

/**
 * Puts a phrase in the matched form: {@link phraseKey}, slips corrected, fillers dropped.
 *
 * @param text - What was said.
 * @returns The matched form.
 */
export const matchForm = (text: string): string => {
  let key = correctedForm(text);
  for (let changed = true; changed;) {
    changed = false;
    for (const filler of LEADING)
      if (key.startsWith(`${filler} `)) {
        key = key.slice(filler.length + 1);
        changed = true;
      }
    for (const filler of TRAILING)
      if (key.endsWith(` ${filler}`)) {
        key = key.slice(0, -filler.length - 1);
        changed = true;
      }
  }
  return key.trim();
};

/** Escapes a word for a regular expression. */
const escapeWord = (word: string): string =>
  word.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** The parts of a phrase: words, `{slot}`, `(one|other)` and `[optional|words]`. */
const PHRASE_PARTS = /(\{\w+\}|\([^()]*\)|\[[^[\]]*\])/;

/**
 * Compiles a phrase. Besides plain words and `{name}` slots, a phrase may hold `(add|insert|put)`
 * (one of the choices) and `[a|the|this]` (one of the choices, or nothing), so one line covers the
 * ways a thing is said.
 *
 * @param commandId - Its command.
 * @param say - The phrase.
 * @param fixed - The arguments it fixes.
 * @returns The compiled phrase.
 * @throws Error when a phrase starts with an optional group or a group holds no words.
 */
const compile = (
  commandId: string,
  say: string,
  fixed: Record<string, unknown>,
): Phrase => {
  const units: string[] = [];
  const slots: string[] = [];
  let literal = 0;
  let grouped = false;
  for (const part of say.split(PHRASE_PARTS)) {
    const lead = units.length ? " " : "";
    // Argument names keep their case (`caseId`), so a slot is read before the phrase key.
    const slot = /^\{(\w+)\}$/.exec(part);
    const group = /^([([])(.*)[)\]]$/.exec(part);
    if (slot) {
      slots.push(slot[1]);
      units.push(`${lead}(?<${slot[1]}>.+?)`);
    } else if (group) {
      const optional = group[1] === "[";
      const choices = group[2].split("|").map(phraseKey).filter(Boolean);
      if (!choices.length || (optional && !units.length))
        throw new Error(
          `Grammar phrase "${say}" of ${commandId}: expected a group of words after the first word, received "${part}"`,
        );
      const either = choices.map(escapeWord).join("|");
      units.push(optional ? `(?: (?:${either}))?` : `${lead}(?:${either})`);
      grouped = true;
      if (!optional) literal += 1;
    } else {
      const words = phraseKey(part);
      if (!words) continue;
      units.push(`${lead}${words.split(" ").map(escapeWord).join(" ")}`);
      literal += words.split(" ").length;
    }
  }
  return {
    commandId,
    pattern: new RegExp(`^${units.join("")}$`),
    slots,
    fixed,
    literal,
    key: slots.length || grouped ? "" : phraseKey(say),
  };
};

/** The grammar's phrases, most specific first. */
const GRAMMAR_PHRASES: Phrase[] = Object.entries(VOICE_GRAMMAR.commands)
  .flatMap(([commandId, entries]) =>
    entries.map((entry) =>
      typeof entry === "string"
        ? compile(commandId, entry, {})
        : compile(commandId, entry.say, entry.args),
    ),
  )
  .sort((left, right) => right.literal - left.literal);

/** Number words, by their key. */
const NUMBER_WORDS = new Map(
  Object.entries(VOICE_GRAMMAR.numbers).map(([word, value]) => [
    phraseKey(word),
    value,
  ]),
);

/** Number words that multiply what came before them, by their key. */
const MULTIPLIERS = new Map(
  Object.entries(VOICE_GRAMMAR.multipliers).map(([word, value]) => [
    phraseKey(word),
    value,
  ]),
);

/**
 * Reads a number said in digits or words ("12", "twelve", "twenty five", "one hundred twenty",
 * "60 percent").
 *
 * @param words - The words.
 * @returns The number, or `null`.
 */
export const parseSpokenNumber = (words: string): number | null => {
  const tokens = words
    .replace(/\b(percent|per cent|%|slice|image|number)\b/g, " ")
    .trim()
    .split(/\s+/)
    .filter((token) => token && token !== "and");
  if (!tokens.length) return null;
  if (tokens.length === 1 && /^\d+(\.\d+)?$/.test(tokens[0]))
    return Number(tokens[0]);
  let total = 0;
  for (const token of tokens) {
    const multiplier = MULTIPLIERS.get(token);
    if (multiplier !== undefined) {
      total = (total || 1) * multiplier;
      continue;
    }
    const value = /^\d+$/.test(token) ? Number(token) : NUMBER_WORDS.get(token);
    if (value === undefined) return null;
    total += value;
  }
  return total;
};

/**
 * @param schema - An argument schema.
 * @returns The JSON types it allows.
 */
const typesOf = (schema: ArgSchema): string[] => [
  ...(Array.isArray(schema.type)
    ? schema.type
    : schema.type
      ? [schema.type]
      : []),
  ...(schema.anyOf ?? []).flatMap(typesOf),
];

/**
 * @param schema - An argument schema.
 * @returns Its enum values, those of its alternatives included.
 */
const enumOf = (schema: ArgSchema): unknown[] => [
  ...(schema.enum ?? []),
  ...(schema.anyOf ?? []).flatMap(enumOf),
];

/**
 * Finds the listed case a name says.
 *
 * @param words - The words ("tom cruise", "cruise's").
 * @param cases - The listed cases.
 * @returns The case id when exactly one case's patient fits, else `null`.
 */
const caseByName = (
  words: string,
  cases: MatchSources["cases"],
): string | null => {
  const said = words
    .replace(/'s\b/g, "")
    .replace(/\b(the|case|patient|of|mr|mrs|ms|doctor)\b/g, " ")
    .split(/\s+/)
    .filter(Boolean);
  if (!said.length) return null;
  const fits = cases.filter((row) => {
    const name = phraseKey(row.name).split(" ");
    return said.every((word) => name.includes(word));
  });
  return fits.length === 1 ? fits[0].id : null;
};

/**
 * Reads one captured argument.
 *
 * @param name - The argument's name.
 * @param words - Its words, in the matched form.
 * @param said - The whole utterance as said (for text arguments).
 * @param schema - Its schema, or `undefined` when the command does not declare it.
 * @param sources - The cases.
 * @returns The value, or `undefined` when the words do not make one.
 */
const readSlot = (
  name: string,
  words: string,
  said: string,
  schema: ArgSchema | undefined,
  sources: MatchSources,
): unknown => {
  if (!schema) return undefined;
  const allowed = enumOf(schema);
  const types = typesOf(schema);
  const inEnum = (value: unknown) => !allowed.length || allowed.includes(value);
  const numeric = types.includes("number") || types.includes("integer");
  const spoken = VOICE_GRAMMAR.values[name];
  if (spoken)
    for (const [value, phrases] of Object.entries(spoken))
      if (phrases.some((phrase) => phraseKey(phrase) === words)) {
        const typed =
          numeric && !types.includes("string") ? Number(value) : value;
        if (inEnum(typed)) return typed;
      }
  if (allowed.length) {
    const flat = words.replace(/\s+/g, "");
    const hit = allowed.find(
      (value) =>
        typeof value === "string" &&
        (value.toLowerCase() === words || value.toLowerCase() === flat),
    );
    if (hit !== undefined) return hit;
    if (name === "caseId") {
      const id = caseByName(
        words,
        sources.cases.filter((row) => allowed.includes(row.id)),
      );
      if (id) return id;
    }
  }
  // A case is only ever a listed one: words naming no listed patient are no case.
  if (name === "caseId")
    return allowed.length
      ? undefined
      : (caseByName(words, sources.cases) ?? undefined);
  if (numeric) {
    const number = parseSpokenNumber(words);
    if (number === null) return undefined;
    const value =
      schema.maximum !== undefined && schema.maximum <= 1 && number > 1
        ? number / 100
        : number;
    if (schema.minimum !== undefined && value < schema.minimum)
      return undefined;
    if (schema.maximum !== undefined && value > schema.maximum)
      return undefined;
    return inEnum(value) ? value : undefined;
  }
  if (types.includes("string") && !allowed.length) return asSaid(said, words);
  return undefined;
};

/**
 * The schema of one argument of a command: in its properties, or in one alternative's.
 *
 * @param schema - The command's argument schema.
 * @param name - The argument.
 * @returns Its schema, or `undefined`.
 */
const argSchemaOf = (
  schema: ArgsSchema | null,
  name: string,
): ArgSchema | undefined =>
  schema?.properties?.[name] ??
  schema?.anyOf?.map((option) => argSchemaOf(option, name)).find(Boolean);

/** Share of differing characters a near miss may have. */
const NEAR_MISS = 0.12;

/**
 * Edit distance of two strings.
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

/** Compiled phrases per names table, so a table is compiled once. */
const compiled = new WeakMap<MatchSources["names"], Phrase[]>();

/**
 * @param names - Titles and short names by command id.
 * @returns The grammar's phrases, then the names'.
 */
const phrasesFor = (names: MatchSources["names"]): Phrase[] => {
  const known = compiled.get(names);
  if (known) return known;
  // A name two commands share reaches the planner rather than either command.
  const owners = new Map<string, Set<string>>();
  for (const [commandId, entries] of Object.entries(names))
    for (const name of entries) {
      const key = phraseKey(name);
      owners.set(key, (owners.get(key) ?? new Set()).add(commandId));
    }
  const phrases = [
    ...GRAMMAR_PHRASES,
    ...Object.entries(names).flatMap(([commandId, entries]) =>
      entries
        .filter((name) => owners.get(phraseKey(name))?.size === 1)
        .map((name) => compile(commandId, name, {})),
    ),
  ];
  compiled.set(names, phrases);
  return phrases;
};

/**
 * Matches one clause.
 *
 * @param clause - The clause as said.
 * @param sources - Schemas, names and cases.
 * @returns The step, or `null` when nothing fits (or two commands fit equally).
 */
export const matchClause = (
  clause: string,
  sources: MatchSources,
): MatchedStep | null => {
  const key = matchForm(clause);
  if (!key) return null;
  const phrases = phrasesFor(sources.names);
  // The words as said first ("sync now" is a phrase of its own), then without their fillers.
  const said = correctedForm(clause);
  for (const form of said === key ? [key] : [said, key])
    for (const phrase of phrases) {
      const schema = sources.schemaOf(phrase.commandId);
      if (schema === undefined) continue;
      const groups =
        phrase.pattern.exec(form)?.groups ??
        (phrase.slots.length ? null : phrase.pattern.test(form) ? {} : null);
      if (!groups) continue;
      const args: Record<string, unknown> = { ...phrase.fixed };
      let fits = true;
      for (const slot of phrase.slots) {
        const value = readSlot(
          slot,
          groups[slot],
          clause,
          argSchemaOf(schema, slot),
          sources,
        );
        if (value === undefined) {
          fits = false;
          break;
        }
        args[slot] = value;
      }
      if (!fits) continue;
      return Object.keys(args).length
        ? { commandId: phrase.commandId, args }
        : { commandId: phrase.commandId };
    }
  if (key.length < 6) return null;
  const near = phrases
    .filter(
      (phrase) =>
        phrase.key && sources.schemaOf(phrase.commandId) !== undefined,
    )
    .map((phrase) => ({
      phrase,
      miss: distance(phrase.key, key) / Math.max(phrase.key.length, key.length),
    }))
    .filter(({ miss }) => miss <= NEAR_MISS)
    .sort((left, right) => left.miss - right.miss);
  if (!near.length) return null;
  const best = near.filter(({ miss }) => miss === near[0].miss);
  if (new Set(best.map(({ phrase }) => phrase.commandId)).size > 1) return null;
  const { phrase } = best[0];
  return Object.keys(phrase.fixed).length
    ? { commandId: phrase.commandId, args: { ...phrase.fixed } }
    : { commandId: phrase.commandId };
};

/**
 * Splits an utterance at its joiners.
 *
 * @param text - The utterance as said.
 * @returns Its clauses as said, in order, with the joiner before each (empty for the first).
 */
export const splitClauses = (
  text: string,
): { joiner: string; clause: string }[] => {
  const pattern = new RegExp(
    `\\s*(,|;|\\.(?=\\s)|\\b(?:${SEPARATORS.map((separator) =>
      separator.replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/ /g, "\\s+"),
    ).join("|")})\\b)\\s*`,
    "gi",
  );
  const parts: { joiner: string; clause: string }[] = [];
  let last = 0;
  let joiner = "";
  for (const found of text.matchAll(pattern)) {
    const clause = text.slice(last, found.index).trim();
    if (clause) parts.push({ joiner, clause });
    joiner = found[0].trim();
    last = (found.index ?? 0) + found[0].length;
  }
  const tail = text.slice(last).trim();
  if (tail) parts.push({ joiner, clause: tail });
  return parts;
};

/**
 * Puts clauses back into words, each after its joiner.
 *
 * @param parts - Clauses with their joiners, as {@link splitClauses} gives them.
 * @returns The words; the first clause's joiner is left out.
 */
export const joinClauses = (
  parts: readonly { joiner: string; clause: string }[],
): string =>
  parts
    .map((part, offset) =>
      offset ? `${part.joiner} ${part.clause}` : part.clause,
    )
    .join(" ")
    .trim();

/**
 * Matches an utterance: whole, else clause by clause from the start.
 *
 * @param text - The utterance as said.
 * @param sources - Schemas, names and cases.
 * @returns The steps matched from the start and the words left for the planner.
 */
export const matchSeries = (
  text: string,
  sources: MatchSources,
): SeriesMatch => {
  const clauses = splitClauses(text);
  // A series whose every clause is a command wins over one phrase swallowing the joiners into
  // free text ("search for cruise and open it").
  if (clauses.length > 1) {
    const each = clauses.map((part) => matchClause(part.clause, sources));
    if (each.every(Boolean)) return { steps: each as MatchedStep[], rest: "" };
  }
  const whole = matchClause(text, sources);
  if (whole) return { steps: [whole], rest: "" };
  const steps: MatchedStep[] = [];
  let index = 0;
  while (index < clauses.length) {
    let matched: MatchedStep | null = null;
    let end = index;
    for (let last = index; last < clauses.length && !matched; last += 1) {
      matched = matchClause(
        joinClauses(clauses.slice(index, last + 1)),
        sources,
      );
      end = last;
    }
    if (!matched) break;
    steps.push(matched);
    index = end + 1;
  }
  return { steps, rest: joinClauses(clauses.slice(index)) };
};

/**
 * The help list's example of a phrase: each `{name}` filled with its example (`examples`), each
 * `(one|other)` group as its first choice, each `[optional]` group left out.
 *
 * @param say - The phrase.
 * @returns The phrase as one would say it.
 */
export const examplePhrase = (say: string): string =>
  say
    .replace(/\(([^()|]*)[^()]*\)/g, "$1")
    .replace(/\s*\[[^[\]]*\]/g, "")
    .replace(
      /\{(\w+)\}/g,
      (_, name: string) => VOICE_GRAMMAR.examples[name] ?? name,
    )
    .replace(/\s+/g, " ")
    .trim();

/**
 * The phrases of a command in the grammar, as written.
 *
 * @param commandId - The command.
 * @returns Its phrases, in order; empty when it has none.
 */
export const phrasesOf = (commandId: string): string[] =>
  (VOICE_GRAMMAR.commands[commandId] ?? []).map((entry) =>
    typeof entry === "string" ? entry : entry.say,
  );

/** Words that say nothing about which command is meant (`plainWords`). */
const PLAIN_WORDS = new Set(VOICE_GRAMMAR.plainWords.map(phraseKey));

/**
 * @param word - A word in {@link phraseKey} form.
 * @returns The word without a plural `s` ("images" → "image"; "class", "is" kept), so a phrase
 *   counts as naming the thing whether it was said once or many times.
 */
const singular = (word: string): string =>
  word.length > 3 && word.endsWith("s") && !word.endsWith("ss")
    ? word.slice(0, -1)
    : word;

/**
 * @param text - Words.
 * @returns Its words that name something: {@link matchForm}, plain words left out, each
 *   {@link singular}.
 */
const meaningfulWords = (text: string): string[] =>
  matchForm(text)
    .split(" ")
    .filter((word) => word && !PLAIN_WORDS.has(word))
    .map(singular);

/** Words that say what to do rather than what to do it to (`actionWords`), {@link singular}. */
const ACTION_WORDS = new Set(
  VOICE_GRAMMAR.actionWords.map((word) => singular(phraseKey(word))),
);

/** How close a grammar phrase is to what was said ({@link closeness}). */
interface Closeness {
  /** Twice the phrase's parts found in the words, over the parts and the words together, 0 to 1. */
  score: number;
  /** The meaningful words said that the phrase holds. */
  used: ReadonlySet<string>;
  /** Whether the phrase as shown holds an action word (`actionWords`): it reads as an instruction. */
  instructs: boolean;
  /** The phrase as one would say it to come closest. */
  phrase: string;
}

/**
 * How close a grammar phrase is to what was said, and the phrase as one would say it to come
 * closest. A part is a word, a `{slot}` (never found) or a group, found when one of its choices was
 * said as written (each meaningful word said is found once; plural and singular are the same word);
 * a group shows the choice said, an optional group counts only when found and is shown only when
 * said.
 *
 * @param say - The phrase as written in the grammar.
 * @param form - What was said, in {@link matchForm}, each word {@link singular}.
 * @param said - The meaningful words said.
 * @returns Its {@link Closeness}.
 */
const closeness = (
  say: string,
  form: string,
  said: ReadonlySet<string>,
): Closeness => {
  const used = new Set<string>();
  const finds = (words: string[]) =>
    words.length > 0 &&
    words.every((word) => said.has(word) && !used.has(word));
  const spoken = (choice: string) =>
    ` ${form} `.includes(
      ` ${phraseKey(choice).split(" ").map(singular).join(" ")} `,
    );
  const shown: string[] = [];
  let parts = 0;
  let found = 0;
  for (const part of say.split(PHRASE_PARTS)) {
    const group = /^([([])(.*)[)\]]$/.exec(part);
    if (/^\{\w+\}$/.test(part)) {
      parts += 1;
      shown.push(part);
    } else if (group) {
      const choices = group[2].split("|");
      const hit = choices.find(
        (choice) => spoken(choice) && finds(meaningfulWords(choice)),
      );
      if (hit) {
        found += 1;
        for (const word of meaningfulWords(hit)) used.add(word);
      }
      if (hit || group[1] === "(") parts += 1;
      const plain = hit ?? choices.find(spoken);
      if (plain !== undefined || group[1] === "(")
        shown.push(plain ?? choices[0]);
    } else {
      for (const word of meaningfulWords(part)) {
        parts += 1;
        if (finds([word])) {
          found += 1;
          used.add(word);
        }
      }
      shown.push(part);
    }
  }
  const phrase = examplePhrase(shown.join(" "));
  return {
    score: parts + said.size ? (2 * found) / (parts + said.size) : 0,
    used,
    instructs: meaningfulWords(phrase).some((word) => ACTION_WORDS.has(word)),
    phrase,
  };
};

/**
 * Compares two candidates, larger first: each key in turn decides, the first that differs wins.
 *
 * @param left - Keys of one.
 * @param right - Keys of the other.
 * @returns Below zero when `left` comes first.
 */
const byKeys = (left: number[], right: number[]): number => {
  for (let index = 0; index < left.length; index += 1)
    if (left[index] !== right[index]) return right[index] - left[index];
  return 0;
};

/**
 * Phrases close to what was said, for an utterance nothing was made of, one per offered command
 * that shares a meaningful word with it.
 *
 * What was said splits into the things it names and its action words (`actionWords`). Commands
 * whose phrases hold more of the things named come first, then those that also hold the action
 * ("remove key images": the key image removals, then adding a key image, then other removals). A
 * command is shown by its first phrase holding the most of the things named, the action said and a
 * verb, in that order; equal commands are ordered by {@link closeness}, then as the grammar lists
 * them. Without a thing named, by closeness alone.
 *
 * @param text - What was said.
 * @param sources - Which commands are offered.
 * @param count - How many.
 * @returns Example phrases as one would say them, closest first; empty when none shares a word.
 */
export const suggestPhrases = (
  text: string,
  sources: MatchSources,
  count: number,
): string[] => {
  const form = matchForm(text).split(" ").map(singular).join(" ");
  const said = new Set(meaningfulWords(text));
  const things = [...said].filter((word) => !ACTION_WORDS.has(word));
  const actions = [...said].filter((word) => ACTION_WORDS.has(word));
  const share = (words: string[], used: ReadonlySet<string>) =>
    words.length
      ? words.filter((word) => used.has(word)).length / words.length
      : 0;
  const best = new Map<string, { close: Closeness; keys: number[] }>();
  for (const [commandId, entries] of Object.entries(VOICE_GRAMMAR.commands)) {
    if (sources.schemaOf(commandId) === undefined) continue;
    for (const entry of entries) {
      const close = closeness(
        typeof entry === "string" ? entry : entry.say,
        form,
        said,
      );
      if (close.score === 0) continue;
      const keys = things.length
        ? [
            share(things, close.used),
            share(actions, close.used),
            Number(close.instructs),
          ]
        : [close.score];
      const kept = best.get(commandId);
      if (!kept || byKeys(keys, kept.keys) < 0)
        best.set(commandId, { close, keys });
    }
  }
  return [...best.values()]
    .sort((left, right) =>
      byKeys(
        [...left.keys, left.close.score],
        [...right.keys, right.close.score],
      ),
    )
    .slice(0, count)
    .map(({ close }) => close.phrase);
};

/** Self-correction markers, as word lists, longest first. */
const CORRECTION_MARKERS = [...VOICE_GRAMMAR.selfCorrection]
  .map((marker) => phraseKey(marker).split(" "))
  .sort((left, right) => right.length - left.length);

/** Words a correction may start with that the corrected words do not repeat. */
const CORRECTION_LEAD = new Set(["the", "a", "an", "to"]);

/**
 * Readings of a phrase that corrects itself ("open case five, no, six"; "go to slice twelve, I
 * mean fourteen"): the words after the last marker (`selfCorrection`) replace as many words before
 * it, or (said as a command of their own) stand alone. The caller keeps the first reading that
 * matches whole.
 *
 * @param text - The utterance as said.
 * @returns The readings, most likely first; empty when the phrase holds no marker between words.
 */
export const selfCorrections = (text: string): string[] => {
  const words = phraseKey(text).split(" ").filter(Boolean);
  let at = -1;
  let size = 0;
  for (const marker of CORRECTION_MARKERS)
    for (
      let index = words.length - marker.length - 1;
      index >= Math.max(at + size, 1);
      index -= 1
    )
      if (marker.every((word, offset) => words[index + offset] === word)) {
        at = index;
        size = marker.length;
        break;
      }
  if (at <= 0) return [];
  const before = words.slice(0, at);
  const after = words.slice(at + size);
  const replaced = splitClauses(after.join(" "))[0]?.clause.split(" ") ?? [];
  const tail = after.slice(replaced.length);
  const readings = [after.join(" ")];
  for (const lead of [
    replaced,
    replaced.filter((word) => !CORRECTION_LEAD.has(word)),
  ])
    if (lead.length && lead.length < before.length)
      readings.push(
        [
          ...before.slice(0, before.length - lead.length),
          ...lead,
          ...tail,
        ].join(" "),
      );
  const clauses = splitClauses(before.join(" "));
  if (clauses.length > 1)
    readings.push(
      `${joinClauses(clauses.slice(0, -1))} ${clauses[clauses.length - 1].joiner} ${after.join(" ")}`,
    );
  return [...new Set(readings)];
};

/** A way of pointing at a control on screen: its verbs, which controls it reaches, what it does. */
interface Pointing {
  /** Verbs as word lists. */
  verbs: string[][];
  /** Roles of the controls it reaches; empty for any. */
  roles: string[];
  /** States one of which the controls it reaches have; empty for any. */
  states: string[];
  /** Puts the cursor in the control instead of clicking it. */
  focus: boolean;
}

/** The ways of pointing (`pointing`), then any control by `clickVerbs`; longer verbs first. */
const POINTINGS: Pointing[] = [
  ...Object.values(VOICE_GRAMMAR.pointing).map((way) => ({
    verbs: way.verbs.map((verb) => phraseKey(verb).split(" ")),
    roles: way.roles ?? [],
    states: way.states ?? [],
    focus: way.action === "focus",
  })),
  {
    verbs: VOICE_GRAMMAR.clickVerbs.map((verb) => phraseKey(verb).split(" ")),
    roles: [],
    states: [],
    focus: false,
  },
].map((way) => ({
  ...way,
  verbs: way.verbs.sort((left, right) => right.length - left.length),
}));

/** Words around a control's name that carry nothing. */
const CONTROL_WORDS = new Set(VOICE_GRAMMAR.controlWords.map(phraseKey));

/** Position words ("second") and the place they say, from `ordinals`. */
const ORDINALS = new Map(
  Object.entries(VOICE_GRAMMAR.ordinals).filter(
    ([word]) => !word.includes(" "),
  ),
);

/** Words that name a text field in general ("the report editor"). */
const FIELD_WORDS = new Set(VOICE_GRAMMAR.fieldWords.map(phraseKey));

/** Key glyphs in control names, and how they are said (`glyphs`). */
const GLYPHS = Object.entries(VOICE_GRAMMAR.glyphs);

/**
 * @param id - A control id of the screen map.
 * @returns Its name as said: the id's name part without the repeat mark (`#2`) or a trailing count
 *   or time (`Drafts6`, `Listening0:41`), key glyphs as their words, in {@link phraseKey} form.
 */
const controlName = (id: string): string =>
  phraseKey(
    GLYPHS.reduce(
      (name, [glyph, said]) => name.replaceAll(glyph, ` ${said} `),
      id
        .split("/")
        .slice(2)
        .join(" ")
        .replace(/#\d+$/, "")
        .replace(/(\D)[\d:]+$/, "$1"),
    ),
  );

/**
 * @param id - A control id of the screen map.
 * @returns Its area (`report`, `statusbar`) in {@link phraseKey} form.
 */
const controlArea = (id: string): string => phraseKey(id.split("/")[0]);

/**
 * @param id - A control id of the screen map.
 * @returns Its role (`button`, `textbox`).
 */
const controlRole = (id: string): string => id.split("/")[1] ?? "";

/**
 * The arguments of the command a control is marked with: its own, else for a control in a pane's
 * header (the pop-out button) the pane it sits in, for every argument whose values name that pane.
 *
 * @param control - The control.
 * @param sources - The commands' schemas.
 * @returns `{ args }`, or nothing when the command takes none.
 */
const ownArgs = (
  control: ScreenControl,
  sources: MatchSources,
): { args?: Record<string, unknown> } => {
  if (control.args) return { args: { ...control.args } };
  const area = control.id.split("/")[0];
  const properties = Object.entries(
    sources.schemaOf(control.command ?? "")?.properties ?? {},
  ).filter(([, schema]) => enumOf(schema).includes(area));
  return properties.length
    ? { args: Object.fromEntries(properties.map(([name]) => [name, area])) }
    : {};
};

/**
 * Finds the control a phrase points at by its name ("click drafts", "press the bold button",
 * "press collapse on the report", "focus the report text", "fold the patient block"): a pointing
 * verb, then words naming exactly one control on screen, its area's name before or after them
 * when the name alone is shared, a position word picking one of several controls named alike ("the
 * second show button"). A clicking verb followed by a command's own words, when no control
 * is named so exactly, runs that command, for controls hidden in a menu ("click section heading"). A focusing verb followed only
 * by an area and general field words ("focus the report editor") reaches the area's one field.
 *
 * @param text - The utterance as said.
 * @param sources - What the matcher reads; its `controls`.
 * @returns For a focusing verb `ui.focus` of the control; else the control's own command with its
 *   arguments when it is marked with one, else a click on it (`ui.activate`); `null` without a
 *   pointing verb, or when the words name no control or several.
 */
export const matchScreenControl = (
  text: string,
  sources: MatchSources,
): MatchedStep | null => {
  if (!sources.controls) return null;
  const words = matchForm(text)
    .split(" ")
    .filter(Boolean)
    .map((word) => word.replace(/'s$/, ""));
  const all = sources.controls();
  const plain = (name: string) =>
    name
      .split(" ")
      .filter((word) => !CONTROL_WORDS.has(word))
      .join(" ");
  const holds = (control: ScreenControl, part: string) =>
    Boolean(part) &&
    ` ${plain(controlName(control.id))} `.includes(` ${part} `);
  for (const way of POINTINGS) {
    const verb = way.verbs.find((candidate) =>
      candidate.every((word, index) => words[index] === word),
    );
    if (!verb) continue;
    const rest = words
      .slice(verb.length)
      .filter((word) => !CONTROL_WORDS.has(word));
    // "the second show button": the second of the controls named so, in screen order, when the
    // words with the position word in them name nothing.
    const position = rest.find((word) => ORDINALS.has(word));
    for (const ordinal of position ? [undefined, position] : [undefined]) {
      const named = rest.filter((word) => word !== ordinal).join(" ");
      if (!named) continue;
      const controls = all.filter(
        (control) =>
          (!way.roles.length || way.roles.includes(controlRole(control.id))) &&
          (!way.states.length ||
            (control.state ?? []).some((state) => way.states.includes(state))),
      );
      const forms = (control: ScreenControl) => {
        const name = plain(controlName(control.id));
        const area = controlArea(control.id);
        return [name, `${area} ${name}`, `${name} ${area}`];
      };
      const exact = controls.filter((control) =>
        forms(control).includes(named),
      );
      const contained = controls.filter(
        (control) =>
          holds(control, named) ||
          holds(
            control,
            ` ${named} `.replace(` ${controlArea(control.id)} `, " ").trim(),
          ),
      );
      // A field named with general field words ("the search field") is its name without them.
      const core = named
        .split(" ")
        .filter((word) => !FIELD_WORDS.has(word))
        .join(" ");
      const onlyField = (control: ScreenControl) =>
        named
          .split(" ")
          .every(
            (word) => word === controlArea(control.id) || FIELD_WORDS.has(word),
          );
      const readings = [
        exact,
        contained,
        way.focus ? controls.filter((control) => holds(control, core)) : [],
        way.focus ? controls.filter(onlyField) : [],
      ];
      const clicking = !way.roles.length && !way.states.length && !way.focus;
      for (const [index, hits] of readings.entries()) {
        const names = new Set(hits.map((control) => controlName(control.id)));
        const control =
          names.size !== 1
            ? undefined
            : ordinal
              ? hits[ORDINALS.get(ordinal)! - 1]
              : hits[0];
        if (control) {
          if (way.focus)
            return { commandId: "ui.focus", args: { id: control.id } };
          return control.command
            ? { commandId: control.command, ...ownArgs(control, sources) }
            : { commandId: "ui.activate", args: { id: control.id } };
        }
        // No one control is named by the words: a command's own words, for controls hidden in a
        // menu ("click section heading") or named alike ("press the history button").
        if (index === 1 && clicking && !ordinal) {
          const command =
            matchClause(named, sources) ?? matchMeaning(named, sources);
          if (command) return command;
        }
        if (names.size > 1) break;
      }
    }
  }
  return null;
};

/** Words said for the same thing, each list read as its first word (`meaning.synonyms`). */
const SYNONYMS = Object.entries(VOICE_GRAMMAR.meaning.synonyms)
  .flatMap(([word, others]) =>
    [word, ...others].map(
      (other) => [phraseKey(other).split(" "), phraseKey(word)] as const,
    ),
  )
  .sort((left, right) => right[0].length - left[0].length);

/**
 * @param words - Words in {@link phraseKey} form.
 * @returns The same words with every synonym read as its first word (`meaning.synonyms`) and the
 *   plain words left out.
 */
const meaningOf = (words: readonly string[]): string[] => {
  const read: string[] = [];
  for (let index = 0; index < words.length;) {
    const found = SYNONYMS.find(([said]) =>
      said.every((word, offset) => words[index + offset] === word),
    );
    if (found) {
      read.push(found[1]);
      index += found[0].length;
    } else read.push(words[index++]);
  }
  return read.filter((word) => word && !PLAIN_WORDS.has(word));
};

/** One part a phrase needs said, for {@link matchMeaning}. */
type MeaningPart =
  | { kind: "words"; choices: string[][]; optional: boolean }
  | { kind: "slot"; name: string };

/**
 * @param say - A grammar phrase, title or short name.
 * @returns Its parts in order, each word of plain text a part of its own.
 */
const meaningParts = (say: string): MeaningPart[] =>
  say.split(PHRASE_PARTS).flatMap((part): MeaningPart[] => {
    const slot = /^\{(\w+)\}$/.exec(part);
    if (slot) return [{ kind: "slot", name: slot[1] }];
    const group = /^([([])(.*)[)\]]$/.exec(part);
    if (group) {
      const choices = group[2]
        .split("|")
        .map((choice) => meaningOf(phraseKey(choice).split(" ")));
      return [
        {
          kind: "words",
          choices: choices.filter((choice) => choice.length),
          optional:
            group[1] === "[" || choices.some((choice) => !choice.length),
        },
      ];
    }
    return meaningOf(phraseKey(part).split(" ")).map((word) => ({
      kind: "words",
      choices: [[word]],
      optional: false,
    }));
  });

/** Phrases per command for {@link matchMeaning}, per names table. */
const meaningPhrases = new WeakMap<
  MatchSources["names"],
  { commandId: string; fixed: Record<string, unknown>; parts: MeaningPart[] }[]
>();

/**
 * Finds the one command whose phrase all of what was said names, in any word order and wording:
 * every word of one of its phrases (grammar phrases, titles, short names), synonyms read as one
 * (`meaning.synonyms`) and plain words left out, is said, each slot is filled from the words said
 * (only slots with a closed set of values, numbers and cases), and at most `meaning.extraWords`
 * words said are left over ("enter a key image to the report" is "add key image").
 *
 * @param text - The utterance as said.
 * @param sources - Schemas, names and cases.
 * @returns The step; `null` when no phrase fits, or phrases of two commands fit equally well.
 */
export const matchMeaning = (
  text: string,
  sources: MatchSources,
): MatchedStep | null => {
  const said = meaningOf(matchForm(text).split(" ").filter(Boolean));
  if (!said.length) return null;
  let phrases = meaningPhrases.get(sources.names);
  if (!phrases) {
    phrases = [
      ...Object.entries(VOICE_GRAMMAR.commands).flatMap(
        ([commandId, entries]) =>
          entries.map((entry) =>
            typeof entry === "string"
              ? { commandId, fixed: {}, parts: meaningParts(entry) }
              : {
                  commandId,
                  fixed: entry.args,
                  parts: meaningParts(entry.say),
                },
          ),
      ),
      ...Object.entries(sources.names).flatMap(([commandId, entries]) =>
        entries.map((name) => ({
          commandId,
          fixed: {},
          // A title or short name in the matched form, as what is said is: a title ending in a
          // filler word ("… now") must fit what was said with that filler dropped.
          parts: meaningParts(matchForm(name)),
        })),
      ),
    ];
    meaningPhrases.set(sources.names, phrases);
  }
  const fits: { step: MatchedStep; used: number }[] = [];
  for (const phrase of phrases) {
    const schema = sources.schemaOf(phrase.commandId);
    if (schema === undefined) continue;
    if (!phrase.parts.some((part) => part.kind === "words" && !part.optional))
      continue;
    const used = new Set<number>();
    const take = (words: string[]) => {
      const places: number[] = [];
      for (const word of words) {
        const place = said.findIndex(
          (candidate, index) =>
            candidate === word && !used.has(index) && !places.includes(index),
        );
        if (place < 0) return false;
        places.push(place);
      }
      for (const place of places) used.add(place);
      return true;
    };
    const args: Record<string, unknown> = { ...phrase.fixed };
    const fitted = phrase.parts.every((part) => {
      if (part.kind === "words")
        return part.choices.some(take) || part.optional;
      const slotSchema = argSchemaOf(schema, part.name);
      if (
        !slotSchema ||
        (!enumOf(slotSchema).length &&
          !typesOf(slotSchema).some(
            (type) => type === "number" || type === "integer",
          ) &&
          part.name !== "caseId")
      )
        return false;
      for (let length = Math.min(3, said.length); length > 0; length -= 1)
        for (let start = 0; start + length <= said.length; start += 1) {
          const span = Array.from({ length }, (_, offset) => start + offset);
          if (span.some((index) => used.has(index))) continue;
          const value = readSlot(
            part.name,
            span.map((index) => said[index]).join(" "),
            text,
            slotSchema,
            sources,
          );
          if (value === undefined) continue;
          for (const index of span) used.add(index);
          args[part.name] = value;
          return true;
        }
      return false;
    });
    if (!fitted || said.length - used.size > VOICE_GRAMMAR.meaning.extraWords)
      continue;
    fits.push({
      step: Object.keys(args).length
        ? { commandId: phrase.commandId, args }
        : { commandId: phrase.commandId },
      used: used.size,
    });
  }
  if (!fits.length) return null;
  const most = Math.max(...fits.map((fit) => fit.used));
  const best = fits.filter((fit) => fit.used === most);
  const steps = new Set(best.map((fit) => JSON.stringify(fit.step)));
  return steps.size === 1 ? best[0].step : null;
};
