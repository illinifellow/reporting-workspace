/**
 * The command model: one descriptor per action of the workstation, the one path every input
 * takes (pointer, keyboard, palette, menu, voice, tests).
 *
 * Modelled on VS Code's commands: a command has an id, an area, an optional argument schema, an
 * availability rule over context keys and a handler. Inputs never call a module directly: they
 * dispatch `command/INVOKE { id, args, source }`; the command saga checks availability and runs
 * the handler, whose actions the owning module's reducers and sagas carry out. A button, a chord
 * and a spoken phrase therefore always agree: if a command is unavailable it is unavailable in
 * every way, for one reason.
 */
import type { UnknownAction } from "@reduxjs/toolkit";
import type { ComponentType, SVGProps } from "react";
import type { z } from "zod";
import type { Guard, RoleRule } from "@/modules/guard";
import type { ViewerFacts } from "@/modules/ohifext/selectors";
import type { Preferences } from "@/modules/settings/config";
import type { SortKey } from "@/modules/worklist/config";
import type { PaneId } from "@/modules/workstation/panes";
import type { RootState } from "@/store/state";

/** Where a command lives: the leader map's rows plus the commands with no leader area. */
export type CommandArea =
  | "worklist"
  | "viewer"
  | "report"
  | "dock"
  | "profile"
  | "settings"
  | "voice"
  | "general";

/** Who invoked a command. */
export type CommandSource =
  "pointer" | "keyboard" | "palette" | "menu" | "voice" | "test";

/** The context keys an availability rule reads. */
export interface CommandContext {
  /** The pane holding the keyboard focus. */
  focusedPane: PaneId;
  /** The full screen shown instead of the dock, or `workspace`. */
  screen: "workspace" | "settings" | "stats";
  /** Panes closed (hidden, still mounted). */
  closedPanes: readonly PaneId[];
  /** Panes in their own browser window. */
  poppedPanes: readonly PaneId[];
  /** Panes minified to a strip. */
  foldedPanes: readonly PaneId[];
  /** Whether the window is narrow (one pane open, the rest strips). */
  narrow: boolean;
  /** The open case, or `null`. */
  openCaseId: string | null;
  /** The worklist row under the keyboard cursor, or `null`. */
  worklistCursorId: string | null;
  /** How many cases the worklist shows. */
  worklistCount: number;
  /** The ids of the cases the worklist shows, in its order. */
  worklistCaseIds: readonly string[];
  /** How many of the reader's cases are unread, loaded or not. */
  worklistUnreadCount: number;
  /** The worklist's sort column. */
  worklistSortKey: SortKey;
  /** Whether the browser reports a connection. */
  online: boolean;
  /** Whether a viewer runs that the `viewer.*` commands act on (the one of the last focus). */
  viewerReady: boolean;
  /** What the active viewer shows: its image count, its study's series, the priors. */
  viewer: ViewerFacts;
  /** Why the open report cannot be edited (reason key), or `null` when it can. */
  reportEditBlock: string | null;
  /** Whether a captured key image would be inserted into the report now. */
  reportCanInsertKeyImage: boolean;
  /** Why a key image cannot be inserted (reason key), or `null` when it can. */
  reportKeyImageBlock: string | null;
  /** Why "Set as caption" cannot apply to the selection (reason key), or `null`. */
  reportCaptionBlock: string | null;
  /**
   * Why each report action cannot run (reason key), or `null`: `sign`, `reopen`, `conclusion`,
   * `review`, `pdf`, `panels` (Checks and History).
   */
  reportActionBlocks: Readonly<Record<string, string | null>>;
  /** The access rules for the signed-in user. */
  guard: Guard;
  /** The reader's preferences (Settings). */
  preferences: Preferences;
  /** Whether the side bar shows its labels. */
  railExpanded: boolean;
  /** The worklist's search text, as typed. */
  worklistQuery: string;
}

/** An icon component (react-icons). */
export type CommandIcon = ComponentType<SVGProps<SVGSVGElement>>;

/**
 * One command.
 *
 * Copy (title, short name, unavailability reasons) lives in `modules/command/strings.yaml` keyed
 * by the command id, so a descriptor holds no words.
 */
export interface CommandDescriptor {
  /** Dotted id, area first: `worklist.next`, `dock.popOut`. */
  id: string;
  /** Area of the leader map and of the palette grouping. */
  area: CommandArea;
  /** Glyph for buttons, the palette and the rail. */
  icon?: CommandIcon;
  /**
   * The glyph for the current state, when it changes with it (a toggle showing what a press will
   * do); absent, {@link CommandDescriptor.icon} always.
   */
  iconFor?: (context: CommandContext, args: unknown) => CommandIcon;
  /**
   * A pane the command belongs to: its keyboard chord fires only while that pane holds the focus
   * (tier-1 chords act on the focused pane). Absent, the chord works everywhere.
   */
  pane?: PaneId;
  /** Schema of the arguments; absent means the command takes none. */
  args?: z.ZodType;
  /**
   * The argument schema the voice planner offers the language model: {@link CommandDescriptor.args}
   * narrowed to what exists now (a case id becomes an enum of the listed cases), so the model can
   * only pick a real target; `null` when there is nothing to pick now (the command is not offered).
   * Absent, the planner offers `args` as it is.
   */
  planArgs?: (context: CommandContext) => z.ZodType | null;
  /**
   * The surface the command acts on (`data-surface` id), pulsed when it runs from the keyboard,
   * the palette or voice, so the reader sees where it landed.
   */
  surface?: (args: unknown, context: CommandContext) => string | null;
  /**
   * The role rule of `modules/guard/config.yaml` the user must pass; failing it, the command is
   * unavailable with the reason `forbiddenRole` before {@link CommandDescriptor.when} is asked
   * (`commandBlockOf` in `modules/command/selectors`).
   */
  guard?: RoleRule;
  /** Whether it is listed in the palette (default true). */
  palette?: boolean;
  /**
   * Availability: `null` when it may run now, else the key of the reason (in the strings'
   * `reasons` block) shown in the button's hover hint, in the palette and in the status bar.
   */
  when?: (context: CommandContext, args: unknown) => string | null;
  /**
   * Whether the action the command started is still running, read from its slice's `requests`;
   * every button and menu row of the command then shows a spinner and stays inert. Absent: never.
   */
  pending?: (state: RootState) => boolean;
  /**
   * The handler: the actions that carry the command out (dispatched in order), or `null` when
   * there is nothing to do.
   */
  run: (
    args: unknown,
    context: CommandContext,
  ) => UnknownAction | UnknownAction[] | null;
}
