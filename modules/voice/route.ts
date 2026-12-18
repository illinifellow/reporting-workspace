/**
 * What a finished phrase becomes, decided without the network: an answer to the waiting question,
 * a control phrase, a spoken edit of the report, dictated text, commands named by their words (a
 * series too, `matcher.ts`) — or nothing the fast path knows, which goes to the planner. A series
 * whose start the fast path knows runs that start at once and leaves the rest to the planner.
 *
 * Order: the question first (a phrase that picks a choice answers it; a confirmation also takes
 * yes and no), then control phrases (any mode, fillers around them allowed), then spoken edits
 * (any mode), then dictation in the `dictation` mode (shown as Dictate), then command phrases in
 * the `command` mode (shown as Control) — a phrase
 * that corrects itself ("open case five, no, six") is read as corrected when only that reading
 * matches whole; a phrase pointing at a control by its name ("click drafts") runs that control's
 * command, or clicks it. A phrase opening a case by its patient's name ("open tom cruise") opens
 * the one fitting listed case before anything else is tried; when several patients fit, or none,
 * and nothing else matches, it is refused with the candidates' names (`casename.ts`).
 */
import { normaliseDictation } from "@/modules/voice/dictation";
import {
  matchChoice,
  matchControl,
  matchEdit,
  type EditIntent,
} from "@/modules/voice/grammar";
import {
  matchForm,
  matchMeaning,
  matchScreenControl,
  matchSeries,
  selfCorrections,
  type MatchSources,
} from "@/modules/voice/matcher";
import type { VoiceMode } from "@/modules/voice/config";
import { matchCaseName } from "@/modules/voice/casename";
import type {
  PlannedStep,
  VoiceMissReason,
  VoiceQuestion,
} from "@/modules/voice/types";

/** Where a phrase goes. */
export type VoiceRoute =
  | {
      kind: "steps";
      steps: PlannedStep[];
      source: "fast" | "ai";
      answered: boolean;
      /** Words after the steps that the fast path did not know: the planner's, once they ran. */
      rest: string;
    }
  | { kind: "cancel" }
  | { kind: "undo" }
  | { kind: "plan" }
  /** A phrase opening a case by a name that fits several patients or none: refused, with names. */
  | { kind: "miss"; reason: VoiceMissReason; suggestions: string[] }
  | { kind: "nothing" };

/**
 * The steps of a spoken edit.
 *
 * @param edit - The edit.
 * @returns Its report text commands.
 */
export const editSteps = (edit: EditIntent): PlannedStep[] => {
  switch (edit.kind) {
    case "newLine":
      return [{ commandId: "report.text.newLine" }];
    case "newParagraph":
      return [{ commandId: "report.text.newParagraph" }];
    case "deleteLastSentence":
      return [{ commandId: "report.text.deleteLastSentence" }];
    case "deleteSelection":
      return [{ commandId: "report.text.deleteSelection" }];
    case "replace":
      return [
        {
          commandId: "report.text.replace",
          args: { quote: edit.quote, with: edit.with },
        },
      ];
    case "select":
      return [{ commandId: "report.text.select", args: { quote: edit.quote } }];
    case "selectAndDelete":
      return [
        {
          commandId: "report.text.selectAndDelete",
          args: { quote: edit.quote },
        },
      ];
  }
};

/**
 * Decides where a phrase goes.
 *
 * @param input - The phrase, the mode, the waiting question (or `null`), what the command matcher
 *   reads (schemas, names, cases), the report text before the caret (for dictation), and whether
 *   the report holds a phrase (absent: always), so a command-mode phrase quoting words the report
 *   lacks is read as a command.
 * @returns The route: steps (with their source, whether they answer the question, and the words
 *   after them left for the planner), a cancel, an undo of the last phrase, a refused case name
 *   with candidates, the planner, or nothing
 *   (dictation that normalised to no text).
 */
export const routeUtterance = (input: {
  text: string;
  mode: VoiceMode;
  question: VoiceQuestion | null;
  sources: MatchSources;
  textBefore: string;
  quoteExists?: (quote: string) => boolean;
}): VoiceRoute => {
  const { text, mode, question, sources, textBefore, quoteExists } = input;
  if (question) {
    const choice = matchChoice(
      text,
      question.choices.map((option) => option.label),
      question.confirm,
    );
    if (choice >= 0)
      return {
        kind: "steps",
        steps: question.choices[choice].steps,
        source: "ai",
        answered: true,
        rest: "",
      };
  }
  const fast = (steps: PlannedStep[], rest = ""): VoiceRoute => ({
    kind: "steps",
    steps,
    source: "fast",
    answered: false,
    rest,
  });
  switch (matchControl(text) ?? matchControl(matchForm(text))) {
    case "stopListening":
      return fast([{ commandId: "voice.listen", args: { on: false } }]);
    case "cancel":
      return { kind: "cancel" };
    case "undo":
      return { kind: "undo" };
    case "scratchThat":
      return fast([{ commandId: "report.text.scratch" }]);
    case "commandMode":
      return fast([{ commandId: "voice.mode.command" }]);
    case "dictationMode":
      return fast([{ commandId: "voice.mode.dictation" }]);
    default:
      break;
  }
  const edit = matchEdit(text);
  // In command mode a phrase naming report words ("select two side by side") is an edit only when
  // the report holds those words; otherwise it is a command.
  const quoted =
    edit && "quote" in edit && mode === "command"
      ? (quoteExists?.(edit.quote) ?? true)
      : true;
  if (edit && quoted) return fast(editSteps(edit));
  if (mode === "dictation") {
    const written = normaliseDictation(text, textBefore);
    return written
      ? fast([{ commandId: "report.text.insert", args: { text: written } }])
      : { kind: "nothing" };
  }
  const byName = matchCaseName(text, sources.cases);
  if (byName?.kind === "one")
    return fast([
      { commandId: "worklist.openCase", args: { caseId: byName.caseId } },
    ]);
  const said = matchSeries(text, sources);
  if (said.steps.length && !said.rest) return fast(said.steps);
  for (const reading of selfCorrections(text)) {
    const corrected = matchSeries(reading, sources);
    if (corrected.steps.length && !corrected.rest) return fast(corrected.steps);
  }
  if (said.steps.length) return fast(said.steps, said.rest);
  const pointed =
    matchScreenControl(text, sources) ?? matchMeaning(text, sources);
  if (pointed) return fast([pointed]);
  if (byName)
    return {
      kind: "miss",
      reason: byName.kind === "many" ? "manyCases" : "noCase",
      suggestions: byName.candidates.map((name) => `open ${name}`),
    };
  return { kind: "plan" };
};
