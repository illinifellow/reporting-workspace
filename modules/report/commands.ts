/**
 * Commands of the report: the formatting toolbar's actions, key image moves and removals (each through
 * `report/EDITOR_COMMAND { name }`, which the report saga hands to the editor, see `editor/bridge`),
 * the History and Checks panels (open, close, restore the version shown), Sign and Reopen, saving
 * again after a failed save, and the bottom bar's helpers (Generate conclusion,
 * Review with AI, Download PDF), and the text actions voice uses (write at the caret, select,
 * replace or delete a phrase, take back the dictated text). A toolbar button, a chord, the palette
 * and voice do the same thing and are unavailable for the same reason (`context.reportActionBlocks`).
 */
import {
  LuCopy,
  LuFileDown,
  LuArchiveRestore,
  LuListChecks,
  LuGitCompareArrows,
  LuPanelRightClose,
  LuRefreshCcw,
  LuPenLine,
  LuRotateCcw,
  LuTextCursor,
  LuShieldCheck,
  LuWandSparkles,
  LuArrowDown,
  LuArrowUp,
  LuBold,
  LuCaptions,
  LuCornerDownLeft,
  LuDelete,
  LuPilcrow,
  LuReplace,
  LuTextSelect,
  LuEraser,
  LuHeading1,
  LuHeading2,
  LuHistory,
  LuImageMinus,
  LuImageOff,
  LuItalic,
  LuList,
  LuListOrdered,
  LuRedo2,
  LuRemoveFormatting,
  LuUnderline,
  LuUndo2,
} from "react-icons/lu";
import { z } from "zod";
import type { CommandDescriptor, CommandIcon } from "@/modules/command/types";
import { assistActions } from "@/modules/assist/reducer";
import { historyActions } from "@/modules/history/reducer";
import {
  canScratchDictation,
  hasKeyImages,
  hasQuote,
  hasSelection,
} from "@/modules/report/editor/bridge";
import { reportActions } from "@/modules/report/reducer";
import { togglePaneTheme } from "@/modules/settings/paneTheme";
import { ThemeFlipGlyph } from "@/modules/theme/flipglyph";

/**
 * Builds a report action command.
 *
 * @param id - Command id.
 * @param block - Key of `context.reportActionBlocks`.
 * @param icon - Glyph.
 * @param run - The action it dispatches.
 * @param online - Whether it needs a connection.
 * @param pending - Whether its action is running, from the slice's `requests`.
 * @returns The descriptor.
 */
const actionCommand = (
  id: string,
  block: string,
  icon: CommandIcon,
  run: CommandDescriptor["run"],
  online = false,
  pending?: CommandDescriptor["pending"],
): CommandDescriptor => ({
  id,
  area: "report",
  icon,
  pending,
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

/** A phrase of the report, as said. */
const QUOTE = z.string().trim().min(1).max(500);

/**
 * @param args - Arguments of a text command.
 * @returns The reason key when the quoted phrase is absent from the report, else `null`.
 */
const quoteBlock = (args: unknown): string | null =>
  hasQuote((args as { quote?: string } | undefined)?.quote ?? "")
    ? null
    : "quoteNotFound";

/** @returns `noKeyImages` when the report holds no key image, else `null`. */
const keyImagesBlock = (): string | null =>
  hasKeyImages() ? null : "noKeyImages";

/**
 * Builds a text command: an editor action with arguments, for voice (not listed in the palette).
 *
 * @param name - Editor action name (`text.insert`, …).
 * @param icon - Glyph.
 * @param args - Argument schema, or omitted.
 * @param when - Extra availability rule after the report's own.
 * @returns The descriptor `report.<name>`.
 */
const textCommand = (
  name: string,
  icon: CommandIcon,
  args?: z.ZodType,
  when?: (args: unknown) => string | null,
): CommandDescriptor => ({
  id: `report.${name}`,
  area: "report",
  icon,
  palette: false,
  args,
  surface: () => "pane.report",
  when: (context, given) => context.reportEditBlock ?? when?.(given) ?? null,
  run: (given) => reportActions.EDITOR_COMMAND({ name, args: given }),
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
  textCommand(
    "text.insert",
    LuPenLine,
    z.object({ text: z.string().min(1).max(5000) }).strict(),
  ),
  textCommand(
    "text.caret",
    LuTextCursor,
    z
      .object({
        heading: z.string().trim().min(1).max(80),
        to: z.enum(["top", "bottom"]),
      })
      .strict(),
  ),
  textCommand("text.newLine", LuCornerDownLeft),
  textCommand("text.newParagraph", LuPilcrow),
  textCommand("text.deleteLastSentence", LuDelete),
  textCommand("text.deleteSelection", LuDelete, undefined, () =>
    hasSelection() ? null : "nothingSelected",
  ),
  textCommand(
    "text.select",
    LuTextSelect,
    z.object({ quote: QUOTE }).strict(),
    quoteBlock,
  ),
  textCommand(
    "text.selectAndDelete",
    LuDelete,
    z.object({ quote: QUOTE }).strict(),
    quoteBlock,
  ),
  textCommand(
    "text.replace",
    LuReplace,
    z.object({ quote: QUOTE, with: z.string().max(500) }).strict(),
    quoteBlock,
  ),
  textCommand("text.scratch", LuUndo2, undefined, () =>
    canScratchDictation() ? null : "nothingDictated",
  ),
  editorCommand("keyImage.moveUp", LuArrowUp),
  editorCommand("keyImage.moveDown", LuArrowDown),
  editorCommand("keyImage.removeLast", LuImageMinus, keyImagesBlock),
  editorCommand("keyImage.removeAll", LuImageOff, keyImagesBlock),
  actionCommand("report.history", "panels", LuHistory, () =>
    reportActions.TOGGLE_PANEL("history"),
  ),
  actionCommand("report.checks.toggle", "panels", LuListChecks, () =>
    reportActions.TOGGLE_PANEL("checks"),
  ),
  actionCommand("report.diff.toggle", "panels", LuGitCompareArrows, () =>
    reportActions.EDITOR_COMMAND({ name: "diff.toggle" }),
  ),
  {
    // The report pane's own theme: flips it to the theme opposite to what it shows, and the
    // choice then stays when the app's theme changes (`modules/settings/paneTheme`).
    id: "report.theme.toggle",
    area: "report",
    icon: ThemeFlipGlyph,
    surface: () => "pane.report",
    run: (_args, context) =>
      togglePaneTheme(context.preferences.display.paneThemes, "report"),
  },
  {
    id: "report.panel.close",
    area: "report",
    icon: LuPanelRightClose,
    surface: () => "pane.report",
    run: () => [historyActions.CLOSE_PREVIEW(), reportActions.SET_PANEL(null)],
  },
  actionCommand(
    "report.history.restore",
    "panels",
    LuArchiveRestore,
    () => historyActions.RESTORE_REQUESTED(),
    false,
    (state) => state.history.requests.restore === "pending",
  ),
  {
    id: "report.retrySave",
    area: "report",
    icon: LuRefreshCcw,
    surface: () => "pane.report",
    run: () => reportActions.RETRY_SAVE(),
  },
  actionCommand(
    "report.sign",
    "sign",
    LuPenLine,
    () => reportActions.POST_SIGN_REQUESTED(),
    false,
    (state) => state.report.requests.sign === "pending",
  ),
  actionCommand(
    "report.reopen",
    "reopen",
    LuRotateCcw,
    () => reportActions.POST_REOPEN_REQUESTED(),
    false,
    (state) => state.report.requests.reopen === "pending",
  ),
  actionCommand(
    "report.conclusion",
    "conclusion",
    LuWandSparkles,
    () => assistActions.CONCLUSION_REQUESTED(),
    true,
    (state) => state.assist.requests.conclusion === "pending",
  ),
  actionCommand(
    "report.review",
    "review",
    LuShieldCheck,
    () => assistActions.REVIEW_REQUESTED(),
    true,
    (state) => state.assist.requests.review === "pending",
  ),
  actionCommand(
    "report.pdf",
    "pdf",
    LuFileDown,
    () => assistActions.PDF_REQUESTED(),
    true,
    (state) => state.assist.requests.pdf === "pending",
  ),
  {
    id: "report.copy",
    area: "report",
    icon: LuCopy,
    surface: () => "pane.report",
    when: (context) => (context.openCaseId ? null : "noCase"),
    run: () => reportActions.COPY_REQUESTED(),
  },
];
