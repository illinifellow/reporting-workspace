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

/**
 * Compiles a phrase.
 *
 * @param commandId - Its command.
 * @param say - The phrase.
 * @param fixed - The arguments it fixes.
 * @returns The compiled phrase.
 */
const compile = (
  commandId: string,
  say: string,
  fixed: Record<string, unknown>,
): Phrase => {
  // Argument names keep their case (`caseId`), so a slot stands in the key as its position.
  const names = [...say.matchAll(/\{(\w+)\}/g)].map((found) => found[1]);
  let position = 0;
  const slots: string[] = [];
  const words = phraseKey(
    say.replace(/\{\w+\}/g, () => ` slot${position++}slot `),
  ).split(" ");
  const source = words
    .map((word) => {
      const slot = /^slot(\d+)slot$/.exec(word);
      if (slot) {
        const name = names[Number(slot[1])];
        slots.push(name);
        return `(?<${name}>.+?)`;
      }
      return word.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    })
    .join(" ");
  return {
    commandId,
    pattern: new RegExp(`^${source}$`),
    slots,
    fixed,
    literal: words.length - slots.length,
    key: slots.length ? "" : phraseKey(say),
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
 * The help list's example of a phrase: each `{name}` filled with its example (`examples`).
 *
 * @param say - The phrase.
 * @returns The phrase as one would say it.
 */
export const examplePhrase = (say: string): string =>
  say.replace(
    /\{(\w+)\}/g,
    (_, name: string) => VOICE_GRAMMAR.examples[name] ?? name,
  );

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

/**
 * Phrases close to what was said, for an utterance nothing was made of: the grammar's phrases of
 * the offered commands that share the most words with it, one per command.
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
  // Words of four letters or more: "the", "and", "for" say nothing about a command.
  const said = new Set(
    matchForm(text)
      .split(" ")
      .filter((word) => word.length > 3),
  );
  const best = new Map<string, { phrase: string; score: number }>();
  for (const [commandId, entries] of Object.entries(VOICE_GRAMMAR.commands)) {
    if (sources.schemaOf(commandId) === undefined) continue;
    for (const entry of entries) {
      const phrase = examplePhrase(
        typeof entry === "string" ? entry : entry.say,
      );
      const words = phraseKey(phrase).split(" ");
      const score =
        words.filter((word) => said.has(word)).length / words.length;
      if (score > (best.get(commandId)?.score ?? 0))
        best.set(commandId, { phrase, score });
    }
  }
  return [...best.values()]
    .sort((left, right) => right.score - left.score)
    .slice(0, count)
    .map(({ phrase }) => phrase);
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

/** Verbs that point at a control, as word lists, longest first. */
const CLICK_VERBS = [...VOICE_GRAMMAR.clickVerbs]
  .map((verb) => phraseKey(verb).split(" "))
  .sort((left, right) => right.length - left.length);

/** Words around a control's name that carry nothing. */
const CONTROL_WORDS = new Set(VOICE_GRAMMAR.controlWords.map(phraseKey));

/**
 * @param id - A control id of the screen map.
 * @returns Its name as said: the id's name part without the repeat mark (`#2`) or a trailing count
 *   (`Drafts6`), in {@link phraseKey} form.
 */
const controlName = (id: string): string =>
  phraseKey(
    id
      .split("/")
      .slice(2)
      .join(" ")
      .replace(/#\d+$/, "")
      .replace(/(\D)\d+$/, "$1"),
  );

/**
 * Finds the control a phrase points at by its name ("click drafts", "press the bold button"): a
 * pointing verb, then words naming exactly one control on screen.
 *
 * @param text - The utterance as said.
 * @param sources - What the matcher reads; its `controls`.
 * @returns The control's own command with its arguments when it is marked with one, else a click
 *   on it (`ui.activate`); `null` without a pointing verb, or when the words name no control or
 *   several.
 */
export const matchScreenControl = (
  text: string,
  sources: MatchSources,
): MatchedStep | null => {
  const words = matchForm(text).split(" ").filter(Boolean);
  const verb = CLICK_VERBS.find((candidate) =>
    candidate.every((word, index) => words[index] === word),
  );
  if (!verb || !sources.controls) return null;
  const named = words
    .slice(verb.length)
    .filter((word) => !CONTROL_WORDS.has(word))
    .join(" ");
  if (!named) return null;
  const controls = sources.controls();
  const plain = (name: string) =>
    name
      .split(" ")
      .filter((word) => !CONTROL_WORDS.has(word))
      .join(" ");
  const exact = controls.filter(
    (control) => plain(controlName(control.id)) === named,
  );
  const hits = exact.length
    ? exact
    : controls.filter((control) =>
        ` ${plain(controlName(control.id))} `.includes(` ${named} `),
      );
  const distinct = new Map(
    hits.map((control) => [controlName(control.id), control]),
  );
  if (distinct.size !== 1) return null;
  const [control] = distinct.values();
  return control.command
    ? {
        commandId: control.command,
        ...(control.args ? { args: { ...control.args } } : {}),
      }
    : { commandId: "ui.activate", args: { id: control.id } };
};
