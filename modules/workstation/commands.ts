/**
 * Commands of the workstation shell: focus, collapse, close, pop out and return a pane, reset
 * the layout, the side bar, the palette, the voice pane, stats and the sync centre.
 *
 * A command that acts on "the pane" takes an optional `{ pane }`; without it, it acts on the
 * focused pane, which is what a chord or the palette means.
 */
import {
  LuChartColumn,
  LuCloud,
  LuSearch,
  LuExternalLink,
  LuLayoutDashboard,
  LuMic,
  LuPanelLeft,
  LuSquareArrowDownLeft,
  LuX,
  LuArrowRightLeft,
} from "react-icons/lu";
import { z } from "zod";
import { PaneFoldIcon, PaneUnfoldIcon } from "@/modules/dock/foldIcon";
import { commandActions } from "@/modules/command/reducer";
import type {
  CommandContext,
  CommandDescriptor,
  CommandIcon,
} from "@/modules/command/types";
import { WORKSTATION_CONFIG } from "@/modules/workstation/config";
import { PANE_GLYPHS } from "@/modules/workstation/glyphs";
import { workstationActions } from "@/modules/workstation/reducer";
import {
  CASE_PANES,
  isPaneId,
  paneFamily,
  PANE_IDS,
  type BasePaneId,
  type PaneId,
} from "@/modules/workstation/panes";

/** Optional pane argument. */
const PANE_ARGS = z
  .object({ pane: z.string().refine(isPaneId, "Unknown pane") })
  .strict()
  .optional();

/**
 * The pane a command acts on.
 *
 * @param args - `{ pane }` or nothing.
 * @param context - Command context.
 * @returns The named pane, else the focused one.
 */
export const targetPane = (args: unknown, context: CommandContext): PaneId => {
  const pane = (args as { pane?: unknown } | undefined)?.pane;
  return isPaneId(pane) ? pane : context.focusedPane;
};

/** Icons of the panes, shared by the side bar, the palette and the empty states. */
export const PANE_ICONS = Object.fromEntries(
  WORKSTATION_CONFIG.panes.map((pane) => [pane.id, PANE_GLYPHS[pane.icon]]),
) as Readonly<Record<BasePaneId, CommandIcon>>;

const focusCommand = (pane: BasePaneId): CommandDescriptor => ({
  id: `dock.focus.${pane}`,
  area: "dock",
  icon: PANE_ICONS[pane],
  surface: () => `pane.${pane}`,
  when: (context) =>
    CASE_PANES.includes(pane) && !context.openCaseId ? "noCase" : null,
  // A toggle: a hidden pane comes back and takes the focus; a shown one (docked or folded to
  // a strip) is hidden, kept mounted as a closed pane; a pane in its own window is focused.
  run: (_args, context) =>
    context.closedPanes.includes(pane) || context.poppedPanes.includes(pane)
      ? workstationActions.FOCUS_PANE(pane)
      : workstationActions.CLOSE_PANE(pane),
});

/** The shell's commands. */
export const WORKSTATION_COMMANDS: readonly CommandDescriptor[] = [
  {
    id: "commands.palette",
    area: "general",
    icon: LuSearch,
    run: () => commandActions.SET_PALETTE_OPEN(true),
  },
  ...PANE_IDS.map(focusCommand),
  {
    id: "dock.focusNext",
    area: "dock",
    icon: LuArrowRightLeft,
    surface: (_args, context) => {
      const open = PANE_IDS.filter(
        (pane) => !context.closedPanes.includes(pane),
      );
      return `pane.${open[(open.indexOf(paneFamily(context.focusedPane)) + 1) % open.length]}`;
    },
    run: (_args, context) => {
      const open = PANE_IDS.filter(
        (pane) => !context.closedPanes.includes(pane),
      );
      const next =
        open[
          (open.indexOf(paneFamily(context.focusedPane)) + 1) % open.length
        ] ?? context.focusedPane;
      return workstationActions.FOCUS_PANE(next);
    },
  },
  {
    id: "dock.toggleCollapse",
    area: "dock",
    icon: PaneFoldIcon,
    iconFor: (context, args) =>
      context.foldedPanes.includes(targetPane(args, context))
        ? PaneUnfoldIcon
        : PaneFoldIcon,
    args: PANE_ARGS,
    when: (context, args) => {
      const pane = targetPane(args, context);
      if (context.closedPanes.includes(pane)) return "paneClosed";
      if (context.poppedPanes.includes(pane)) return "panePopped";
      return context.narrow ? "narrowWindow" : null;
    },
    run: (args, context) => {
      const pane = targetPane(args, context);
      return workstationActions.FOLD_PANE({
        pane,
        kind: context.foldedPanes.includes(pane) ? "expand" : "collapse",
      });
    },
  },
  {
    id: "dock.close",
    area: "dock",
    icon: LuX,
    args: PANE_ARGS,
    when: (context, args) =>
      context.closedPanes.includes(targetPane(args, context))
        ? "paneClosed"
        : null,
    run: (args, context) =>
      workstationActions.CLOSE_PANE(targetPane(args, context)),
  },
  {
    id: "dock.popOut",
    area: "dock",
    icon: LuExternalLink,
    args: PANE_ARGS,
    when: (context, args) => {
      const pane = targetPane(args, context);
      if (context.closedPanes.includes(pane)) return "paneClosed";
      return context.poppedPanes.includes(pane) ? "panePopped" : null;
    },
    run: (args, context) =>
      workstationActions.POP_OUT(targetPane(args, context)),
  },
  {
    id: "dock.return",
    area: "dock",
    icon: LuSquareArrowDownLeft,
    args: PANE_ARGS,
    when: (context, args) =>
      context.poppedPanes.includes(targetPane(args, context))
        ? null
        : "paneNotPopped",
    run: (args, context) =>
      workstationActions.RETURN_PANE(targetPane(args, context)),
  },
  {
    id: "dock.resetLayout",
    area: "dock",
    icon: LuLayoutDashboard,
    run: () => workstationActions.RESET_LAYOUT(),
  },
  {
    id: "dock.toggleRail",
    area: "dock",
    icon: LuPanelLeft,
    run: () => workstationActions.TOGGLE_RAIL(),
  },
  {
    id: "voice.panel.toggle",
    area: "voice",
    icon: LuMic,
    run: (_args, context) =>
      context.closedPanes.includes("voice")
        ? [
            workstationActions.SHOW_PANE("voice"),
            workstationActions.FOCUS_PANE("voice"),
          ]
        : workstationActions.CLOSE_PANE("voice"),
  },
  {
    // Listening for a spoken command: the microphone in the side bar (a click toggles, a hold
    // listens while held) and Space held. `{ on }` starts or stops it; what listening does is
    // voice's to fill in.
    id: "voice.listen",
    area: "voice",
    icon: LuMic,
    args: z.object({ on: z.boolean() }).strict(),
    run: (args) =>
      workstationActions.SET_LISTENING((args as { on: boolean }).on),
  },
  {
    id: "stats.open",
    guard: "stats.own",
    area: "general",
    icon: LuChartColumn,
    // A toggle: open the stats, or back to the workspace when they are open.
    run: (_args, context) =>
      workstationActions.OPEN_SCREEN(
        context.screen === "stats" ? "workspace" : "stats",
      ),
  },
  {
    id: "sync.open",
    area: "general",
    icon: LuCloud,
    // A toggle: open the sync centre, or close it when it is open.
    run: () => workstationActions.TOGGLE_SYNC(),
  },
];
