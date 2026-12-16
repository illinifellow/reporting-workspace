/**
 * Commands of the worklist: move the cursor, open the selected case, open a listed case by id (voice),
 * open the first unread case, refresh, switch tabs, sort, search, load more rows, cards or table.
 *
 * ↑ ↓ and Enter belong to the worklist pane (they fire only while it has the focus); the first
 * unread case opens from anywhere.
 */
import {
  LuArrowDown,
  LuArrowDownUp,
  LuArrowUp,
  LuFolderOpen,
  LuInbox,
  LuRefreshCw,
  LuSearch,
  LuSearchX,
  LuTable,
  LuListPlus,
} from "react-icons/lu";
import { z } from "zod";
import type { CommandDescriptor } from "@/modules/command/types";
import { SORT_KEYS, WORKLIST_CONFIG } from "@/modules/worklist/config";
import { worklistActions } from "@/modules/worklist/reducer";
import { workstationActions } from "@/modules/workstation/reducer";

/** The worklist's commands. */
export const WORKLIST_COMMANDS: readonly CommandDescriptor[] = [
  {
    id: "worklist.next",
    area: "worklist",
    pane: "worklist",
    icon: LuArrowDown,
    when: (context) => (context.worklistCount ? null : "noCases"),
    run: () => worklistActions.MOVE_CURSOR(1),
  },
  {
    id: "worklist.previous",
    area: "worklist",
    pane: "worklist",
    icon: LuArrowUp,
    when: (context) => (context.worklistCount ? null : "noCases"),
    run: () => worklistActions.MOVE_CURSOR(-1),
  },
  {
    id: "worklist.open",
    area: "worklist",
    pane: "worklist",
    icon: LuFolderOpen,
    when: (context) => (context.worklistCursorId ? null : "noCursor"),
    run: (_args, context) =>
      context.worklistCursorId
        ? worklistActions.TOGGLE_CASE(context.worklistCursorId)
        : null,
  },
  {
    // A case by id, for voice ("open the case of Jane Doe"); the planner offers only listed cases.
    id: "worklist.openCase",
    area: "worklist",
    icon: LuFolderOpen,
    palette: false,
    args: z.object({ caseId: z.string().min(1) }).strict(),
    planArgs: ({ worklistCaseIds: [first, ...rest] }) =>
      first ? z.object({ caseId: z.enum([first, ...rest]) }).strict() : null,
    surface: () => "pane.worklist",
    when: (context, args) =>
      context.worklistCaseIds.includes(
        (args as { caseId?: string })?.caseId ?? "",
      )
        ? null
        : "caseNotListed",
    run: (args) =>
      worklistActions.OPEN_CASE((args as { caseId: string }).caseId),
  },
  {
    id: "worklist.openFirstUnread",
    area: "worklist",
    icon: LuInbox,
    surface: () => "pane.worklist",
    when: (context) => (context.worklistUnreadCount ? null : "noUnread"),
    run: () => worklistActions.OPEN_FIRST_UNREAD(),
  },
  {
    id: "worklist.refresh",
    area: "worklist",
    icon: LuRefreshCw,
    surface: () => "pane.worklist",
    run: () => worklistActions.GET_CASES(),
  },
  ...WORKLIST_CONFIG.tabs.map((tab): CommandDescriptor => ({
    id: `worklist.tab.${tab.id}`,
    area: "worklist",
    surface: () => "pane.worklist",
    run: () => worklistActions.SET_TAB(tab.id),
  })),
  {
    id: "worklist.sort",
    area: "worklist",
    icon: LuArrowDownUp,
    run: (_args, context) =>
      worklistActions.SORT_BY(
        SORT_KEYS[
          (SORT_KEYS.indexOf(context.worklistSortKey) + 1) % SORT_KEYS.length
        ],
      ),
  },
  {
    id: "worklist.sortBy",
    area: "worklist",
    icon: LuArrowDownUp,
    palette: false,
    args: z
      .object({
        column: z.enum(SORT_KEYS).describe("The column to sort by"),
      })
      .strict(),
    surface: () => "pane.worklist",
    run: (args) =>
      worklistActions.SORT_BY(
        (args as { column: (typeof SORT_KEYS)[number] }).column,
      ),
  },
  {
    id: "worklist.search",
    area: "worklist",
    icon: LuSearch,
    palette: false,
    args: z
      .object({
        query: z
          .string()
          .trim()
          .min(1)
          .max(100)
          .describe("Words to find: a patient's name, an accession, a study"),
      })
      .strict(),
    surface: () => "pane.worklist",
    run: (args) => worklistActions.SET_QUERY((args as { query: string }).query),
  },
  {
    id: "worklist.clearSearch",
    area: "worklist",
    icon: LuSearchX,
    surface: () => "pane.worklist",
    when: (context) => (context.worklistQuery ? null : "noSearch"),
    run: () => worklistActions.SET_QUERY(""),
  },
  {
    id: "worklist.loadMore",
    area: "worklist",
    icon: LuListPlus,
    surface: () => "pane.worklist",
    run: () => worklistActions.GET_MORE_CASES(),
  },
  {
    // The worklist is a table while its pane holds every column, else cards: the table fills
    // the workspace with the worklist, the cards bring every pane back.
    id: "worklist.view",
    area: "worklist",
    icon: LuTable,
    palette: false,
    args: z.object({ view: z.enum(["cards", "table"]) }).strict(),
    surface: () => "pane.worklist",
    run: (args) =>
      (args as { view: "cards" | "table" }).view === "table"
        ? [
            workstationActions.SHOW_PANE("worklist"),
            workstationActions.ORDER_DOCK({
              kind: "maximize",
              panelId: "worklist",
            }),
          ]
        : workstationActions.ORDER_DOCK({ kind: "expandAll" }),
  },
];
