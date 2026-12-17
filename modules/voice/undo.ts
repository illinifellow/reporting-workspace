/**
 * "Undo that": what the last phrase changed, taken back by commands. Before a phrase runs, the
 * workspace state voice can put back is noted ({@link UndoPoint}); undoing the phrase compares that
 * note with the state now and turns each difference into a command (the screen, the closed panes,
 * the open case, the worklist's tab, search and sort, the reader's settings, the theme), and turns
 * each of its other done steps into the inverse command of `config.yaml` → `undo.inverse`. A step
 * neither covers is reported as not undone.
 */
import type { RootState } from "@/store/state";
import { selectPreferences } from "@/modules/settings/selectors";
import { themeFromCookie, type ThemeName } from "@/modules/theme";
import type { PlannedStep, VoiceStep } from "@/modules/voice/types";
import { VOICE_CONFIG } from "@/modules/voice/config";
import {
  selectWorklistQuery,
  selectWorklistSort,
  selectWorklistTab,
} from "@/modules/worklist/selectors";
import {
  selectClosedPanes,
  selectScreen,
  selectSyncOpen,
} from "@/modules/workstation/selectors";

/** The workspace state voice can put back, noted before a phrase runs. */
export interface UndoPoint {
  screen: string;
  syncOpen: boolean;
  closed: readonly string[];
  openCaseId: string | null;
  theme: ThemeName;
  worklist: {
    tab: string;
    query: string;
    sort: { key: string; direction: "asc" | "desc" };
  };
  /** The reader's settings by section, as stored. */
  preferences: Record<string, Record<string, unknown>>;
}

/** Settings sections voice may set (`settings.set`). */
const SPOKEN_SECTIONS = ["display", "workflow", "viewer", "voice"];

/**
 * Notes the state of a phrase's start.
 *
 * @param state - The store's state.
 * @param openCaseId - The open case, or `null`.
 * @returns The note.
 */
export const readUndoPoint = (
  state: RootState,
  openCaseId: string | null,
): UndoPoint => ({
  screen: selectScreen(state),
  syncOpen: selectSyncOpen(state),
  closed: [...selectClosedPanes(state)],
  openCaseId,
  theme: themeFromCookie(
    typeof document === "undefined" ? undefined : document.cookie,
  ),
  worklist: {
    tab: selectWorklistTab(state),
    query: selectWorklistQuery(state),
    sort: { ...selectWorklistSort(state) },
  },
  preferences: selectPreferences(state) as unknown as UndoPoint["preferences"],
});

/**
 * @param value - Any value.
 * @returns Whether it is a switch or a choice (what `settings.set` takes).
 */
const isScalar = (value: unknown) =>
  typeof value === "boolean" || typeof value === "string";

/**
 * The commands that put the noted state back.
 *
 * @param before - The note taken before the phrase.
 * @param now - The state now, in the same form.
 * @returns The steps, in the order they run: the screen, panes, case, worklist, settings, theme.
 */
const restoreSteps = (before: UndoPoint, now: UndoPoint): PlannedStep[] => {
  const steps: PlannedStep[] = [];
  if (before.screen !== now.screen)
    steps.push(
      before.screen === "workspace"
        ? { commandId: "settings.close" }
        : { commandId: `${before.screen}.open` },
    );
  if (before.syncOpen !== now.syncOpen) steps.push({ commandId: "sync.open" });
  for (const pane of now.closed)
    if (!before.closed.includes(pane))
      steps.push({ commandId: "dock.show", args: { pane } });
  for (const pane of before.closed)
    if (!now.closed.includes(pane))
      steps.push({ commandId: "dock.close", args: { pane } });
  if (before.openCaseId && before.openCaseId !== now.openCaseId)
    steps.push({
      commandId: "worklist.openCase",
      args: { caseId: before.openCaseId },
    });
  if (before.worklist.tab !== now.worklist.tab)
    steps.push({ commandId: `worklist.tab.${before.worklist.tab}` });
  if (before.worklist.query !== now.worklist.query)
    steps.push(
      before.worklist.query
        ? {
            commandId: "worklist.search",
            args: { query: before.worklist.query },
          }
        : { commandId: "worklist.clearSearch" },
    );
  const sort = before.worklist.sort;
  if (
    sort.key !== now.worklist.sort.key ||
    sort.direction !== now.worklist.sort.direction
  )
    steps.push({
      commandId: "worklist.sortBy",
      args: { column: sort.key, order: sort.direction },
    });
  for (const section of SPOKEN_SECTIONS)
    for (const [key, value] of Object.entries(
      before.preferences[section] ?? {},
    ))
      if (isScalar(value) && now.preferences[section]?.[key] !== value)
        steps.push({
          commandId: "settings.set",
          args: { preference: `${section}.${key}`, value },
        });
  if (before.theme !== now.theme)
    steps.push({
      commandId: "profile.setTheme",
      args: { theme: before.theme },
    });
  return steps;
};

/**
 * Command ids whose effect {@link restoreSteps} puts back, by prefix: their steps need no inverse.
 */
const RESTORED_BY_STATE = [
  "settings.",
  "profile.setTheme",
  "profile.toggleTheme",
  "worklist.",
  "stats.",
  "sync.open",
  "dock.close",
  "dock.show",
  "voice.panel.toggle",
];

/** What undoing a phrase takes. */
export interface UndoPlan {
  /** The commands that take the phrase back. */
  steps: PlannedStep[];
  /** Commands of the phrase that nothing takes back (they stay as they are). */
  left: string[];
}

/**
 * Plans the undo of one phrase.
 *
 * @param before - The note taken before the phrase ran.
 * @param now - The state now, in the same form.
 * @param done - The phrase's steps (only those done count), in the order they ran.
 * @returns The steps that take it back (inverse commands last step first, then the state put
 *   back) and the commands left as they are.
 */
export const planUndo = (
  before: UndoPoint,
  now: UndoPoint,
  done: readonly Pick<VoiceStep, "commandId" | "args" | "status">[],
): UndoPlan => {
  const steps: PlannedStep[] = [];
  const left: string[] = [];
  for (const step of [...done].reverse()) {
    if (step.status !== "done") continue;
    const inverse = VOICE_CONFIG.undo.inverse[step.commandId];
    if (inverse)
      steps.push({
        commandId: inverse.command,
        ...(inverse.args === "none" || !step.args ? {} : { args: step.args }),
      });
    else if (
      !RESTORED_BY_STATE.some((prefix) => step.commandId.startsWith(prefix))
    )
      left.push(step.commandId);
  }
  return { steps: [...steps, ...restoreSteps(before, now)], left };
};
