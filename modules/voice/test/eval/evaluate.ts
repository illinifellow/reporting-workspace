/**
 * The voice evaluation: each phrase of `corpus.yaml` goes through what the workspace does with a
 * heard phrase — the local route (control phrases, edits, the command matcher with series) and,
 * for the words it leaves, the planner — on a captured screen (`fixtures/`: the commands offered
 * and the workspace with its screen map, as the live app sent them), and the steps are judged
 * against the expected ones.
 *
 * The planner's answers are recorded (`recordings.json`, keyed by the prompt and the request), so
 * a run replays them without the network; a recording run (`scripts/voiceEval.ts`) asks the
 * configured model for the ones missing.
 */
import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { resolveCommandStrings } from "@/modules/command/strings";
import { DEFAULT_LOCALE } from "@/modules/i18n";
import type { ArgsSchema, MatchSources } from "@/modules/voice/matcher";
import { routeUtterance } from "@/modules/voice/route";
import type { PlannedStep } from "@/modules/voice/types";
import rawCorpus from "@/modules/voice/test/eval/corpus.yaml";
import {
  PLAN_PROMPT,
  validQuestion,
  validSteps,
  type PlanInput,
} from "@/server/voice/plan";

/** The folder of the evaluation's data. */
export const EVAL_DIR = path.join(process.cwd(), "modules/voice/test/eval");

/** One expected step: arguments compared as a subset. */
export interface ExpectedStep {
  command: string;
  args?: Record<string, unknown>;
}

/** One phrase of the corpus. */
export interface CorpusItem {
  say: string;
  screen: string;
  category: string;
  expect: ExpectedStep[];
  alt?: ExpectedStep[][];
  rest?: boolean;
}

/** The corpus. */
export const CORPUS = rawCorpus as CorpusItem[];

/** A captured planner request: the offered tools and the workspace. */
export type Fixture = Pick<PlanInput, "tools" | "context">;

/** The planner's answer as recorded. */
export interface RecordedAnswer {
  steps: PlannedStep[];
  rest: string;
  question: { text: string } | null;
}

/** Recorded answers by request key. */
export type Recordings = Record<string, RecordedAnswer>;

/** What a phrase became. */
export interface Outcome {
  item: CorpusItem;
  steps: PlannedStep[];
  rest: string;
  /** Who made the steps: the local route only, the planner only, or both. */
  by: "local" | "planner" | "both" | "none";
  /** The planner's request key, when it was asked. */
  key: string | null;
  passed: boolean;
  /** Why it failed, in words. */
  why: string;
}

const fixtures = new Map<string, Fixture>();

/**
 * @param screen - A fixture's name.
 * @returns The captured request.
 * @throws Error when the fixture does not exist.
 */
export const fixtureOf = (screen: string): Fixture => {
  const known = fixtures.get(screen);
  if (known) return known;
  const file = path.join(EVAL_DIR, "fixtures", `${screen}.json`);
  if (!fs.existsSync(file))
    throw new Error(`No fixture "${screen}" (expected ${file})`);
  const fixture = JSON.parse(fs.readFileSync(file, "utf8")) as Fixture;
  fixtures.set(screen, fixture);
  return fixture;
};

const commandStrings = resolveCommandStrings(DEFAULT_LOCALE);

/**
 * What the matcher reads, from a captured request: the offered tools' schemas, the names of those
 * that need no argument, the listed cases.
 *
 * @param fixture - The captured request.
 * @returns The matcher's sources.
 */
export const sourcesOf = (fixture: Fixture): MatchSources => {
  const schemas = new Map(
    fixture.tools.map((tool) => [
      tool.id,
      (tool.args ?? null) as ArgsSchema | null,
    ]),
  );
  const context = fixture.context as {
    cases: { id: string; patient: string }[];
  };
  return {
    schemaOf: (commandId) => schemas.get(commandId),
    names: Object.fromEntries(
      fixture.tools
        .filter(
          (tool) =>
            !tool.args ||
            !((tool.args as { required?: string[] }).required ?? []).length,
        )
        .map((tool) => [
          tool.id,
          [
            commandStrings.titles[tool.id],
            commandStrings.short[tool.id],
          ].filter(Boolean),
        ]),
    ),
    cases: context.cases.map((row) => ({ id: row.id, name: row.patient })),
    controls: () =>
      (
        fixture.context as {
          ui?: { controls: { id: string; command?: string }[] } | null;
        }
      ).ui?.controls ?? [],
  };
};

/**
 * The planner request of words on a screen, and its recording key.
 *
 * @param fixture - The screen.
 * @param words - The words to plan.
 * @param done - Steps already carried out for the phrase.
 * @returns The request and its key (the prompt and the request, hashed).
 */
export const planRequest = (
  fixture: Fixture,
  words: string,
  done: readonly PlannedStep[],
): { request: PlanInput; key: string } => {
  const request: PlanInput = {
    utterance: words,
    mode: "command",
    tools: fixture.tools,
    context: fixture.context,
    done: done.map((step) => ({
      commandId: step.commandId,
      args: step.args ?? {},
    })),
  };
  const key = createHash("sha256")
    .update(PLAN_PROMPT)
    .update("\n")
    .update(JSON.stringify(request))
    .digest("hex")
    .slice(0, 32);
  return { request, key };
};

/**
 * Reads a model's raw answer as the server does.
 *
 * @param raw - The model's JSON answer.
 * @param request - The request it answers.
 * @returns The steps, the rest and the question, checked against the offered tools.
 */
export const readAnswer = (
  raw: unknown,
  request: PlanInput,
): RecordedAnswer => {
  const toolIds = new Set(request.tools.map((tool) => tool.id));
  const { steps, rest, question } = (raw ?? {}) as Record<string, unknown>;
  const valid = validSteps(steps, toolIds);
  const asked = validQuestion(question, toolIds);
  return {
    steps: valid,
    rest: valid.length && typeof rest === "string" ? rest.trim() : "",
    question: asked ? { text: asked.text } : null,
  };
};

/**
 * Whether an argument has the expected value.
 *
 * @param expected - The expected value (`>0`, `<0`, `~0.5`, `@patient:Name` or a plain value).
 * @param actual - The value.
 * @param fixture - The screen (for patients).
 * @returns True when it matches.
 */
const argMatches = (
  expected: unknown,
  actual: unknown,
  fixture: Fixture,
): boolean => {
  if (typeof expected === "string") {
    if (expected === ">0") return typeof actual === "number" && actual > 0;
    if (expected === "<0") return typeof actual === "number" && actual < 0;
    if (expected.startsWith("~"))
      return (
        typeof actual === "number" &&
        Math.abs(actual - Number(expected.slice(1))) <= 0.05
      );
    if (expected.startsWith("@patient:")) {
      const name = expected.slice("@patient:".length);
      const row = (
        fixture.context as { cases: { id: string; patient: string }[] }
      ).cases.find((entry) => entry.patient === name);
      return Boolean(row) && actual === row?.id;
    }
    return (
      typeof actual === "string" &&
      actual.toLowerCase() === expected.toLowerCase()
    );
  }
  return actual === expected;
};

/**
 * Whether steps match one expected list.
 *
 * @param expected - The expected steps.
 * @param steps - The steps.
 * @param fixture - The screen.
 * @returns True when every step has the expected command and arguments, in order.
 */
const stepsMatch = (
  expected: readonly ExpectedStep[],
  steps: readonly PlannedStep[],
  fixture: Fixture,
): boolean =>
  expected.length === steps.length &&
  expected.every((want, index) => {
    const step = steps[index];
    if (step.commandId !== want.command) return false;
    const args = (step.args ?? {}) as Record<string, unknown>;
    return Object.entries(want.args ?? {}).every(([name, value]) =>
      argMatches(value, args[name], fixture),
    );
  });

/** Commands that only open a screen or its section. */
const NAVIGATION =
  /^(settings\.(open|profile|display|workflow|viewer|shortcuts|voice|data)|stats\.open)$/;

/** Asks the model for a request it has no recording of. */
export type AskModel = (request: PlanInput) => Promise<unknown>;

/**
 * Evaluates one phrase.
 *
 * @param item - The phrase.
 * @param recordings - Recorded answers; a new one is added when `ask` is given.
 * @param ask - Asks the model for a missing recording; absent, a missing one fails the phrase.
 * @returns What the phrase became and whether it passed.
 */
export const evaluate = async (
  item: CorpusItem,
  recordings: Recordings,
  ask?: AskModel,
): Promise<Outcome> => {
  const fixture = fixtureOf(item.screen);
  const route = routeUtterance({
    text: item.say,
    mode: "command",
    question: null,
    sources: sourcesOf(fixture),
    textBefore: "",
    quoteExists: (quote) =>
      String(
        (fixture.context as { reportTextBeforeCursor?: string })
          .reportTextBeforeCursor ?? "",
      )
        .toLowerCase()
        .includes(quote.toLowerCase()),
  });
  let steps: PlannedStep[] = [];
  let words = item.say;
  if (route.kind === "steps") {
    steps = route.steps;
    words = route.rest;
  } else if (route.kind !== "plan") words = "";
  const local = steps.length;
  let rest = "";
  let key: string | null = null;
  let question = false;
  if (words) {
    const planned = planRequest(fixture, words, steps);
    key = planned.key;
    let answer = recordings[key];
    if (!answer && ask) {
      answer = readAnswer(await ask(planned.request), planned.request);
      recordings[key] = answer;
    }
    if (!answer)
      return {
        item,
        steps,
        rest: words,
        by: local ? "local" : "none",
        key,
        passed: false,
        why: "no recording of the planner's answer",
      };
    steps = [...steps, ...answer.steps];
    rest = answer.rest;
    question = Boolean(answer.question);
  }
  const by =
    local && steps.length > local
      ? "both"
      : local
        ? "local"
        : steps.length
          ? "planner"
          : "none";
  return { item, steps, rest, by, key, ...judge(item, steps, rest, question) };
};

/**
 * Judges what a phrase became.
 *
 * @param item - The phrase.
 * @param steps - Its steps.
 * @param rest - Words left for a later round.
 * @param question - Whether the planner asked instead.
 * @returns Whether it passed, and why not.
 */
export const judge = (
  item: CorpusItem,
  steps: readonly PlannedStep[],
  rest: string,
  question: boolean,
): { passed: boolean; why: string } => {
  const fixture = fixtureOf(item.screen);
  const lists = [item.expect, ...(item.alt ?? [])];
  // A click on a control marked with a command runs that command: either form is the same step.
  const controls = sourcesOf(fixture).controls?.() ?? [];
  const asCommand = (step: PlannedStep): PlannedStep => {
    const control =
      step.commandId === "ui.activate"
        ? controls.find(
            (candidate) =>
              candidate.id === (step.args as { id?: unknown } | undefined)?.id,
          )
        : undefined;
    return control?.command
      ? { commandId: control.command, args: { ...(control.args ?? {}) } }
      : step;
  };
  // Opening Settings or Stats (or one of their sections) before changing what they show is
  // accepted: it shows the reader what changed.
  const resolved = steps.map(asCommand);
  const shown = resolved.findIndex((step) => !NAVIGATION.test(step.commandId));
  const trimmed = shown > 0 ? resolved.slice(shown) : resolved;
  const matched = lists.some(
    (list) =>
      stepsMatch(list, steps, fixture) ||
      stepsMatch(list, resolved, fixture) ||
      stepsMatch(list, trimmed, fixture),
  );
  const restOk = item.rest ? Boolean(rest) : true;
  const passed = matched && restOk && !question;
  return {
    passed,
    why: passed
      ? ""
      : question
        ? "the planner asked a question"
        : !matched
          ? `got ${JSON.stringify(steps)}`
          : "no rest left for a later round",
  };
};

/**
 * @returns The recorded answers on disk (empty when none yet).
 */
export const readRecordings = (): Recordings => {
  const file = path.join(EVAL_DIR, "recordings.json");
  return fs.existsSync(file)
    ? (JSON.parse(fs.readFileSync(file, "utf8")) as Recordings)
    : {};
};

/**
 * Writes the recorded answers, sorted by key so a diff shows only what changed.
 *
 * @param recordings - The answers.
 */
export const writeRecordings = (recordings: Recordings): void => {
  const sorted = Object.fromEntries(
    Object.entries(recordings).sort(([left], [right]) =>
      left.localeCompare(right),
    ),
  );
  fs.writeFileSync(
    path.join(EVAL_DIR, "recordings.json"),
    `${JSON.stringify(sorted, null, 1)}\n`,
  );
};

/**
 * Accuracy by category and overall.
 *
 * @param outcomes - Judged phrases.
 * @returns Passed and total per category, and `all`.
 */
export const accuracy = (
  outcomes: readonly Outcome[],
): Record<string, { passed: number; total: number }> => {
  const table: Record<string, { passed: number; total: number }> = {};
  for (const outcome of outcomes)
    for (const name of [outcome.item.category, "all"]) {
      table[name] ??= { passed: 0, total: 0 };
      table[name].total += 1;
      if (outcome.passed) table[name].passed += 1;
    }
  return table;
};
