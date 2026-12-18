/**
 * The client half of the voice planner: what `POST /api/voice/plan` is told, and the words of a step.
 *
 * The tools are the commands the user may run (the catalogue the palette, the keyboard and the
 * buttons read), each with its title and how it is said as the description, its argument schema as
 * JSON schema narrowed by its `planArgs` to what exists (a case id becomes an enum of the listed
 * cases), and why it cannot run now when it cannot. The generic `ui.*` tools act on the map of the
 * controls on screen (`modules/uimap`). The context is a small snapshot of the workspace: the
 * listed cases with names and dates, the open case and its studies (target and priors with dates
 * and descriptions, so "the prior from March" names one), the screen, the focused pane, the mode,
 * the report text before the cursor and that map. Nothing else leaves the browser.
 */
import { appMap } from "@/modules/uimap/appmap";
import { z } from "zod";
import { COMMANDS, findCommand } from "@/modules/command/catalog";
import { commandBlockOf } from "@/modules/command/selectors";
import type { CommandStrings } from "@/modules/command/strings";
import type {
  CommandContext,
  CommandDescriptor,
} from "@/modules/command/types";
import { formatUiString } from "@/modules/i18n";
import type { ViewerStudy } from "@/modules/ohifext/reducer";
import type { WorklistCase } from "@/modules/worklist/types";
import { VOICE_CONFIG, type VoiceMode } from "@/modules/voice/config";
import {
  examplePhrase,
  phrasesOf,
  type ArgsSchema,
  type MatchSources,
} from "@/modules/voice/matcher";
import type { VoiceStrings } from "@/modules/voice/strings";
import type { UiSnapshot } from "@/modules/uimap/snapshot";
import type { PlannedStep } from "@/modules/voice/types";

/** A tool offered to the model. */
export interface PlanTool {
  id: string;
  /** The command's title, then how it is said ("say: go to slice 12 | slice 12"). */
  description: string;
  /** JSON schema of the arguments, `null` for none. */
  args: unknown;
  /**
   * Why it cannot run now (the reason's words), when it cannot: it may still follow a step that
   * makes it possible. `later` when its targets are not on screen yet (a case not open).
   */
  blocked?: string;
}

/** Commands voice never offers: listening is started and stopped by control phrases. */
const NOT_OFFERED = new Set(["voice.listen", "commands.palette"]);

/** How many of a command's phrases its tool description carries. */
const SAID_EXAMPLES = 3;

/**
 * Whether voice offers a command to this user at all.
 *
 * @param command - The command.
 * @param context - The command context.
 * @param titles - Command titles by id (a command without one is not offered).
 * @returns True when it is offered.
 */
const isOffered = (
  command: CommandDescriptor,
  context: CommandContext,
  titles: Readonly<Record<string, string>>,
): boolean =>
  !NOT_OFFERED.has(command.id) &&
  Boolean(titles[command.id]) &&
  (!command.guard || context.guard(command.guard));

/**
 * The argument schema voice reads for a command now.
 *
 * @param command - The command.
 * @param context - The command context.
 * @returns The schema narrowed to what exists, the full one when nothing exists yet, `null` for a
 *   command without arguments.
 */
const argsNow = (command: CommandDescriptor, context: CommandContext) =>
  (command.planArgs ? command.planArgs(context) : null) ?? command.args ?? null;

/**
 * The commands this user may run, as tools, each said how it is called and whether it can run now.
 *
 * A command unavailable now is still offered with the reason, so a series may name it after the
 * step that makes it possible; one whose targets are not on screen (a series of a case not open
 * yet) is offered as `later`.
 *
 * @param context - The command context.
 * @param strings - Command copy (`titles`, `reasons`).
 * @returns The tools, in catalogue order.
 */
export const planTools = (
  context: CommandContext,
  strings: Pick<CommandStrings, "titles" | "reasons">,
): PlanTool[] =>
  COMMANDS.flatMap((command) => {
    if (!isOffered(command, context, strings.titles)) return [];
    const narrowed = command.planArgs ? command.planArgs(context) : undefined;
    const schema = narrowed ?? command.args ?? null;
    const said = phrasesOf(command.id).slice(0, SAID_EXAMPLES);
    const block = command.args ? null : commandBlockOf(command, context);
    return [
      {
        id: command.id,
        description: said.length
          ? `${strings.titles[command.id]} (say: ${said.map(examplePhrase).join(" | ")})`
          : strings.titles[command.id],
        args: schema ? z.toJSONSchema(schema) : null,
        ...(narrowed === null
          ? { blocked: "later" }
          : block
            ? { blocked: strings.reasons[block] ?? block }
            : {}),
      },
    ];
  });

/**
 * What the local matcher reads of the workstation now.
 *
 * @param context - The command context.
 * @param strings - Command copy (`titles`, `short`).
 * @param cases - The listed cases.
 * @param controls - Reads the controls on screen, when there is a screen (only called for a phrase
 *   that points at a control by its name).
 * @returns Schemas of the offered commands, the names of those that need no argument, the cases,
 *   the controls.
 */
export const matchSources = (
  context: CommandContext,
  strings: Pick<CommandStrings, "titles" | "short">,
  cases: readonly WorklistCase[],
  controls?: MatchSources["controls"],
): MatchSources => {
  const offered = COMMANDS.filter((command) =>
    isOffered(command, context, strings.titles),
  );
  const schemas = new Map(
    offered.map((command) => {
      const schema = argsNow(command, context);
      return [
        command.id,
        schema ? (z.toJSONSchema(schema) as ArgsSchema) : null,
      ] as const;
    }),
  );
  return {
    schemaOf: (commandId) => schemas.get(commandId),
    names: Object.fromEntries(
      offered
        .filter(
          (command) =>
            !command.args || command.args.safeParse(undefined).success,
        )
        .map((command) => [
          command.id,
          [strings.titles[command.id], strings.short[command.id]].filter(
            Boolean,
          ),
        ]),
    ),
    cases: cases.map((row) => ({ id: row.id, name: row.patientName })),
    ...(controls ? { controls } : {}),
  };
};

/**
 * The workspace snapshot sent with a request.
 *
 * @param input - The listed cases, the open case id and its studies (target first, priors newest
 *   first), the screen, the focused pane, the mode, the report text before the cursor and the map
 *   of the controls on screen (`null` where there is no page to read).
 * @returns The context object.
 */
export const planContext = (input: {
  cases: readonly WorklistCase[];
  openCaseId: string | null;
  studies: readonly ViewerStudy[];
  focusedPane: string;
  mode: VoiceMode;
  reportText: string;
  ui: UiSnapshot | null;
  screen: CommandContext["screen"];
}) => {
  const describe = (row: WorklistCase) => ({
    id: row.id,
    patient: row.patientName,
    sex: row.sex,
    age: row.ageYears,
    study: row.description,
    studyDate: row.studyDate,
    status: row.status,
  });
  const open = input.cases.find((row) => row.id === input.openCaseId);
  return {
    cases: input.cases.slice(0, VOICE_CONFIG.planner.maxCases).map(describe),
    openCase: open ? describe(open) : null,
    studies: input.studies.map((study) => ({
      id: study.studyInstanceUid,
      role: study.role,
      date: study.studyDate,
      description: study.description,
    })),
    screen: input.screen,
    focusedPane: input.focusedPane,
    mode: input.mode,
    reportTextBeforeCursor: input.reportText.slice(
      -VOICE_CONFIG.planner.textChars,
    ),
    ...(input.ui ? { ui: input.ui } : {}),
    app: appMap(),
  };
};

/**
 * The words of a step in the log ("Opening case Jane Doe", "Writing 11 words", "Going to slice 12").
 *
 * @param step - The command and its arguments.
 * @param strings - Voice copy (`labels`).
 * @param commandStrings - Command copy (`titles`).
 * @param cases - The listed cases, for a case's patient name.
 * @returns The label; the command's title for a command without its own label.
 */
export const stepLabel = (
  step: PlannedStep,
  strings: VoiceStrings,
  commandStrings: CommandStrings,
  cases: readonly WorklistCase[],
): string => {
  const args = (step.args ?? {}) as Record<string, unknown>;
  const text = typeof args.text === "string" ? args.text : "";
  const title =
    commandStrings.titles[step.commandId] ??
    commandStrings.short[step.commandId] ??
    strings.labels.unknown;
  const said = (value: unknown) =>
    typeof value === "string" ? (strings.words[value] ?? value) : value;
  const name =
    cases.find((row) => row.id === args.caseId)?.patientName ??
    String(args.caseId ?? "");
  const params: Record<string, string | number> = {
    ...Object.fromEntries(
      Object.entries(args)
        .map(
          ([key, value]) =>
            [
              key,
              // A control of the screen map reads as its name (`report/button/Bold` → "Bold").
              key === "id" && typeof value === "string"
                ? (value.split("/").at(-1) ?? value).replace(/#\d+$/, "")
                : said(value),
            ] as const,
        )
        .filter(
          (entry): entry is readonly [string, string | number] =>
            typeof entry[1] === "string" || typeof entry[1] === "number",
        ),
    ),
    title,
    name,
    words: text.split(/\s+/).filter(Boolean).length,
    quote: String(args.quote ?? ""),
    with: String(said(args.with) ?? ""),
  };
  // Copy falls back to a key's own name, so a command without its own label is asked by `in`; a
  // label naming an argument the step does not carry reads as the command's title.
  const template =
    step.commandId in strings.labels
      ? strings.labels[step.commandId]
      : strings.labels.default;
  const missing = [...template.matchAll(/\{(\w+)\}/g)].some(
    ([, key]) => params[key] === undefined || params[key] === "",
  );
  return formatUiString(missing ? strings.labels.default : template, params);
};

/**
 * Whether a command exists, so a step of a stored or planned log can be checked.
 *
 * @param commandId - Command id.
 * @returns True for a command of the catalogue.
 */
export const isKnownCommand = (commandId: string): boolean =>
  Boolean(findCommand(commandId));
