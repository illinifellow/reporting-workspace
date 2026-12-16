/**
 * Commands of the worklist: move the cursor, open the selected case, open the first unread case,
 * refresh, switch tabs, sort.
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
} from "react-icons/lu";
import type { CommandDescriptor } from "@/modules/command/types";
import { SORT_KEYS, WORKLIST_CONFIG } from "@/modules/worklist/config";
import { worklistActions } from "@/modules/worklist/reducer";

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
        ? worklistActions.OPEN_CASE(context.worklistCursorId)
        : null,
  },
  {
    id: "worklist.openFirstUnread",
    area: "worklist",
    icon: LuInbox,
    surface: () => "pane.worklist",
    when: (context) => (context.worklistFirstUnreadId ? null : "noUnread"),
    run: (_args, context) =>
      context.worklistFirstUnreadId
        ? worklistActions.OPEN_CASE(context.worklistFirstUnreadId)
        : null,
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
];
