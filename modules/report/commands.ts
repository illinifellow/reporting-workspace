/**
 * Commands of the report: the formatting toolbar's actions and key image moves (each through
 * `report/EDITOR_COMMAND { name }`, which the report saga hands to the editor, see `editor/bridge`),
 * the History and Checks panels, Sign and Reopen, and the bottom bar's helpers (Generate conclusion,
 * Review with AI, Download PDF). A toolbar button, a chord, the palette and voice do the same thing
 * and are unavailable for the same reason (`context.reportActionBlocks`).
 */
import {
  LuFileDown,
  LuListChecks,
  LuPenLine,
  LuRotateCcw,
  LuShieldCheck,
  LuWandSparkles,
  LuArrowDown,
  LuArrowUp,
  LuBold,
  LuCaptions,
  LuEraser,
  LuHeading1,
  LuHeading2,
  LuHistory,
  LuItalic,
  LuList,
  LuListOrdered,
  LuRedo2,
  LuRemoveFormatting,
  LuUnderline,
  LuUndo2,
} from "react-icons/lu";
import type { CommandDescriptor, CommandIcon } from "@/modules/command/types";
import { assistActions } from "@/modules/assist/reducer";
import { reportActions } from "@/modules/report/reducer";

/**
 * Builds a report action command.
 *
 * @param id - Command id.
 * @param block - Key of `context.reportActionBlocks`.
 * @param icon - Glyph.
 * @param run - The action it dispatches.
 * @param online - Whether it needs a connection.
 * @returns The descriptor.
 */
const actionCommand = (
  id: string,
  block: string,
  icon: CommandIcon,
  run: CommandDescriptor["run"],
  online = false,
): CommandDescriptor => ({
  id,
  area: "report",
  icon,
  surface: () => "pane.report",
  when: (context) =>
    context.reportActionBlocks[block] ??
    (online && !context.online ? "needsConnection" : null),
  run,
});

/**
 * Builds an editor command.
 *
 * @param name - Editor action name (`bold`, `heading.section`, …).
 * @param icon - Glyph.
 * @param when - Extra availability rule after the report's own.
 * @returns The descriptor `report.<name>`.
 */
const editorCommand = (
  name: string,
  icon: CommandIcon,
  when?: CommandDescriptor["when"],
): CommandDescriptor => ({
  id: `report.${name}`,
  area: "report",
  icon,
  surface: () => "pane.report",
  when: (context, args) =>
    context.reportEditBlock ?? when?.(context, args) ?? null,
  run: () => reportActions.EDITOR_COMMAND({ name }),
});

/** The report's commands. */
export const REPORT_COMMANDS: readonly CommandDescriptor[] = [
  editorCommand("undo", LuUndo2),
  editorCommand("redo", LuRedo2),
  editorCommand("clear", LuEraser),
  editorCommand("heading.section", LuHeading1),
  editorCommand("heading.subsection", LuHeading2),
  editorCommand("bold", LuBold),
  editorCommand("italic", LuItalic),
  editorCommand("underline", LuUnderline),
  editorCommand("bulletList", LuList),
  editorCommand("orderedList", LuListOrdered),
  editorCommand("clearFormatting", LuRemoveFormatting),
  editorCommand(
    "setCaption",
    LuCaptions,
    (context) => context.reportCaptionBlock,
  ),
  editorCommand("keyImage.moveUp", LuArrowUp),
  editorCommand("keyImage.moveDown", LuArrowDown),
  actionCommand("report.history", "panels", LuHistory, () =>
    reportActions.TOGGLE_PANEL("history"),
  ),
  actionCommand("report.checks.toggle", "panels", LuListChecks, () =>
    reportActions.TOGGLE_PANEL("checks"),
  ),
  actionCommand(
    "report.sign",
    "sign",
    LuPenLine,
    () => reportActions.POST_SIGN_REQUESTED(),
    true,
  ),
  actionCommand(
    "report.reopen",
    "reopen",
    LuRotateCcw,
    () => reportActions.POST_REOPEN_REQUESTED(),
    true,
  ),
  actionCommand(
    "report.conclusion",
    "conclusion",
    LuWandSparkles,
    () => assistActions.CONCLUSION_REQUESTED(),
    true,
  ),
  actionCommand(
    "report.review",
    "review",
    LuShieldCheck,
    () => assistActions.REVIEW_REQUESTED(),
    true,
  ),
  actionCommand(
    "report.pdf",
    "pdf",
    LuFileDown,
    () => assistActions.PDF_REQUESTED(),
    true,
  ),
];
