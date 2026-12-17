/**
 * Commands of the workstation shell: show, focus, minimize, restore, close, pop out and return a
 * pane; move, swap, resize and maximize panes; reset the layout; the side bar, the palette, the
 * voice pane, stats and the sync centre.
 *
 * A command that acts on "the pane" takes an optional `{ pane }`; without it, it acts on the
 * focused pane, which is what a chord or the palette means.
 */
import {
  LuArrowLeftRight,
  LuChevronsUpDown,
  LuFullscreen,
  LuMaximize2,
  LuMinimize2,
  LuMove,
  LuPanelTopOpen,
  LuChartColumn,
  LuRotateCw,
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
import { outboxActions } from "@/modules/outbox/reducer";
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

/** A pane named by voice or the palette: one of the workstation's own panes. */
const PANE_NAME = z
  .enum(PANE_IDS as [BasePaneId, ...BasePaneId[]])
  .describe("A pane of the workspace");

/** Arguments naming a pane, the focused one when absent. */
const OPTIONAL_PANE = z.object({ pane: PANE_NAME.optional() }).strict();

/** Arguments of `dock.move`: the side to dock the pane on, of another pane or of the whole dock. */
const MOVE_ARGS = z
  .object({
    pane: PANE_NAME,
    edge: z
      .enum(["left", "right", "top", "bottom"])
      .describe("Side the pane goes to"),
    beside: PANE_NAME.optional().describe(
      "The pane it is placed next to; absent: the side of the whole workspace",
    ),
  })
  .strict();

/** Arguments of `dock.swap`. */
const SWAP_ARGS = z
  .object({ pane: PANE_NAME, with: PANE_NAME })
  .strict()
  .refine((args) => args.pane !== args.with, "two different panes");

/** Arguments of `dock.resize`: the new share, or a change of it, along one dimension. */
const RESIZE_ARGS = z
  .object({
    pane: PANE_NAME.optional(),
    dimension: z
      .enum(["width", "height"])
      .optional()
      .describe("What grows or shrinks; absent: the way the pane is split"),
    share: z
      .number()
      .min(0.05)
      .max(0.95)
      .optional()
      .describe("The pane's new share of its row or column, 0..1 (a half 0.5)"),
    by: z
      .number()
      .min(-0.9)
      .max(0.9)
      .optional()
      .describe("Change of the share: 0.1 a bit, 0.2 a lot; negative shrinks"),
  })
  .strict()
  .refine(
    (args) => args.share !== undefined || args.by !== undefined,
    "give a share or a change",
  );

/**
 * Availability of an order that changes a docked pane.
 *
 * @param context - Command context.
 * @param pane - The pane.
 * @returns `noCase` for a case pane without a case, `paneClosed`, `panePopped`, else `null`.
 */
const dockedBlock = (context: CommandContext, pane: PaneId): string | null => {
  if (CASE_PANES.includes(paneFamily(pane)) && !context.openCaseId)
    return "noCase";
  if (context.closedPanes.includes(pane)) return "paneClosed";
  return context.poppedPanes.includes(pane) ? "panePopped" : null;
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
    planArgs: () => OPTIONAL_PANE,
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
    planArgs: () => OPTIONAL_PANE,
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
    planArgs: () => OPTIONAL_PANE,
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
    planArgs: () => OPTIONAL_PANE,
    when: (context, args) =>
      context.poppedPanes.includes(targetPane(args, context))
        ? null
        : "paneNotPopped",
    run: (args, context) =>
      workstationActions.RETURN_PANE(targetPane(args, context)),
  },
  {
    id: "dock.show",
    area: "dock",
    icon: LuPanelTopOpen,
    palette: false,
    args: z.object({ pane: PANE_NAME }).strict(),
    surface: (args) => `pane.${(args as { pane: BasePaneId }).pane}`,
    when: (context, args) => {
      const { pane } = args as { pane: BasePaneId };
      return CASE_PANES.includes(pane) && !context.openCaseId ? "noCase" : null;
    },
    run: (args, context) => {
      const { pane } = args as { pane: BasePaneId };
      return [
        workstationActions.SHOW_PANE(pane),
        ...(context.foldedPanes.includes(pane)
          ? [workstationActions.FOLD_PANE({ pane, kind: "expand" })]
          : []),
        workstationActions.FOCUS_PANE(pane),
      ];
    },
  },
  {
    id: "dock.minimize",
    area: "dock",
    icon: LuMinimize2,
    palette: false,
    args: OPTIONAL_PANE,
    when: (context, args) => {
      const pane = targetPane(args, context);
      if (context.foldedPanes.includes(pane)) return "paneFolded";
      return (
        dockedBlock(context, pane) ?? (context.narrow ? "narrowWindow" : null)
      );
    },
    run: (args, context) =>
      workstationActions.FOLD_PANE({
        pane: targetPane(args, context),
        kind: "collapse",
      }),
  },
  {
    id: "dock.restore",
    area: "dock",
    icon: LuMaximize2,
    palette: false,
    args: OPTIONAL_PANE,
    when: (context, args) =>
      context.foldedPanes.includes(targetPane(args, context))
        ? null
        : "paneNotFolded",
    run: (args, context) =>
      workstationActions.FOLD_PANE({
        pane: targetPane(args, context),
        kind: "expand",
      }),
  },
  {
    id: "dock.maximize",
    area: "dock",
    icon: LuFullscreen,
    args: OPTIONAL_PANE,
    when: (context, args) =>
      dockedBlock(context, targetPane(args, context)) ??
      (context.narrow ? "narrowWindow" : null),
    run: (args, context) =>
      workstationActions.ORDER_DOCK({
        kind: "maximize",
        panelId: targetPane(args, context),
      }),
  },
  {
    id: "dock.restoreAll",
    area: "dock",
    icon: LuLayoutDashboard,
    when: (context) => (context.foldedPanes.length ? null : "noneFolded"),
    run: () => workstationActions.ORDER_DOCK({ kind: "expandAll" }),
  },
  {
    id: "dock.move",
    area: "dock",
    icon: LuMove,
    palette: false,
    args: MOVE_ARGS,
    when: (context, args) => {
      const { pane, beside } = args as z.infer<typeof MOVE_ARGS>;
      return (
        dockedBlock(context, pane) ??
        (beside ? dockedBlock(context, beside) : null) ??
        (pane === beside ? "samePane" : null)
      );
    },
    run: (args) => {
      const { pane, edge, beside } = args as z.infer<typeof MOVE_ARGS>;
      return workstationActions.ORDER_DOCK({
        kind: "move",
        panelId: pane,
        edge,
        ...(beside ? { besidePanelId: beside } : {}),
      });
    },
  },
  {
    id: "dock.swap",
    area: "dock",
    icon: LuArrowLeftRight,
    palette: false,
    args: SWAP_ARGS,
    when: (context, args) => {
      const { pane, with: other } = args as z.infer<typeof SWAP_ARGS>;
      return dockedBlock(context, pane) ?? dockedBlock(context, other);
    },
    run: (args) => {
      const { pane, with: other } = args as z.infer<typeof SWAP_ARGS>;
      return workstationActions.ORDER_DOCK({
        kind: "swap",
        panelId: pane,
        otherPanelId: other,
      });
    },
  },
  {
    id: "dock.resize",
    area: "dock",
    icon: LuChevronsUpDown,
    palette: false,
    args: RESIZE_ARGS,
    when: (context, args) =>
      dockedBlock(context, targetPane(args, context)) ??
      (context.narrow ? "narrowWindow" : null),
    run: (args, context) => {
      const { dimension, share, by } = args as z.infer<typeof RESIZE_ARGS>;
      return workstationActions.ORDER_DOCK({
        kind: "resize",
        panelId: targetPane(args, context),
        ...(dimension ? { axis: dimension === "width" ? "row" : "col" } : {}),
        ...(share !== undefined ? { share } : {}),
        ...(by !== undefined ? { delta: by } : {}),
      });
    },
  },
  {
    id: "dock.rail",
    area: "dock",
    icon: LuPanelLeft,
    palette: false,
    args: z.object({ expanded: z.boolean() }).strict(),
    run: (args, context) =>
      (args as { expanded: boolean }).expanded === context.railExpanded
        ? null
        : workstationActions.TOGGLE_RAIL(),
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
    // listens while held), the push-to-talk chord and the leader key held. `{ on }` starts or stops
    // it; what listening does is voice's to fill in.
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
  {
    id: "sync.retryAll",
    area: "general",
    icon: LuRotateCw,
    // Sends the waiting changes now; a refused change is never sent again as it is.
    run: () => outboxActions.KICK(),
  },
];
