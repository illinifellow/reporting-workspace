/**
 * Commands of the report: the formatting toolbar's actions, key image moves and the History
 * placeholder. Every one runs through `report/EDITOR_COMMAND { name }`, which the report saga hands
 * to the editor (`editor/bridge`), so a toolbar button, a chord, the palette and voice do the same
 * thing and are unavailable for the same reason (no case, still loading, signed).
 */
import {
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
import { reportActions } from "@/modules/report/reducer";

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
  {
    id: "report.history",
    area: "report",
    icon: LuHistory,
    when: () => "comesLater",
    run: () => null,
  },
];
