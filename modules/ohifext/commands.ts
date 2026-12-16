/**
 * The viewer's commands (`viewer.*`): mouse tools, reset, slice and series steps, layout, the
 * one-up view, the level labels and "Add key image".
 *
 * Each is a descriptor of the command registry, so the toolbar buttons, the tier-1 chords
 * (`Shift+<letter>` while a viewer has the focus), the leader map, the palette and voice run the
 * same handler: a `viewer/RUN` the OHIF bridge carries out on the viewer of the last focus, or a
 * key image request the report answers. Continuous gestures (wheel scrolling, dragging the window)
 * stay OHIF's own; the slice and window commands are their discrete twins.
 */
import {
  LuChevronDown,
  LuChevronUp,
  LuChevronsDown,
  LuChevronsUp,
  LuContrast,
  LuImagePlus,
  LuLayers,
  LuLayoutGrid,
  LuMaximize2,
  LuMove,
  LuRotateCcw,
  LuRuler,
  LuTags,
  LuTriangleRight,
  LuZoomIn,
} from "react-icons/lu";
import type {
  CommandContext,
  CommandDescriptor,
  CommandIcon,
} from "@/modules/command/types";
import { keyImageActions } from "@/modules/keyimage/reducer";
import { uuidv7 } from "@/modules/keyimage/uuid";
import type { ViewerAction, ViewerTool } from "@/modules/ohifext/handle";
import { viewerActions } from "@/modules/ohifext/reducer";

/**
 * Availability shared by every viewer command.
 *
 * @param context - Command context.
 * @returns `noCase` without an open case, `noViewer` while no viewer runs, else `null`.
 */
export const viewerBlock = (context: CommandContext): string | null => {
  if (!context.openCaseId) return "noCase";
  if (!context.viewerReady) return "noViewer";
  return null;
};

/**
 * Availability of "Add key image".
 *
 * @param context - Command context.
 * @returns The viewer's block, else the report's (`reportKeyImageBlock`: no caret, signed, still
 *   loading), else `null`.
 */
export const keyImageBlock = (context: CommandContext): string | null =>
  viewerBlock(context) ?? context.reportKeyImageBlock;

/**
 * A command that runs one viewer action.
 *
 * @param id - Command id.
 * @param icon - Glyph.
 * @param action - The action.
 * @returns The descriptor.
 */
const runCommand = (
  id: string,
  icon: CommandIcon,
  action: ViewerAction,
): CommandDescriptor => ({
  id,
  area: "viewer",
  icon,
  pane: "viewer",
  surface: () => "pane.viewer",
  when: viewerBlock,
  run: () => viewerActions.RUN({ action }),
});

/** The mouse tools, in toolbar order, with their command ids and glyphs. */
export const VIEWER_TOOLS: readonly {
  tool: ViewerTool;
  id: string;
  icon: CommandIcon;
}[] = [
  { tool: "stackScroll", id: "viewer.tool.stackScroll", icon: LuLayers },
  { tool: "windowLevel", id: "viewer.tool.windowLevel", icon: LuContrast },
  { tool: "zoom", id: "viewer.tool.zoom", icon: LuZoomIn },
  { tool: "pan", id: "viewer.tool.pan", icon: LuMove },
  { tool: "length", id: "viewer.tool.length", icon: LuRuler },
  { tool: "angle", id: "viewer.tool.angle", icon: LuTriangleRight },
];

/** Command id of "Add key image". */
export const KEY_IMAGE_COMMAND_ID = "viewer.keyImage";

/** Command id of the level labels switch. */
export const LEVELS_COMMAND_ID = "viewer.levels";

/** The viewer's commands. */
export const VIEWER_COMMANDS: readonly CommandDescriptor[] = [
  ...VIEWER_TOOLS.map(({ tool, id, icon }) =>
    runCommand(id, icon, { kind: "tool", tool }),
  ),
  runCommand("viewer.reset", LuRotateCcw, { kind: "reset" }),
  runCommand("viewer.nextSlice", LuChevronDown, { kind: "slice", step: 1 }),
  runCommand("viewer.previousSlice", LuChevronUp, { kind: "slice", step: -1 }),
  runCommand("viewer.nextSeries", LuChevronsDown, { kind: "series", step: 1 }),
  runCommand("viewer.previousSeries", LuChevronsUp, {
    kind: "series",
    step: -1,
  }),
  runCommand("viewer.layout", LuLayoutGrid, { kind: "layoutNext" }),
  runCommand("viewer.viewport.maximize", LuMaximize2, { kind: "maximize" }),
  {
    id: LEVELS_COMMAND_ID,
    area: "viewer",
    icon: LuTags,
    pane: "viewer",
    surface: () => "pane.viewer",
    when: viewerBlock,
    run: () => viewerActions.TOGGLE_LEVELS(),
  },
  {
    id: KEY_IMAGE_COMMAND_ID,
    area: "viewer",
    icon: LuImagePlus,
    pane: "viewer",
    surface: () => "pane.report",
    when: keyImageBlock,
    run: () =>
      keyImageActions.CAPTURE_REQUESTED({
        requestId: uuidv7(),
        target: { kind: "caret" },
      }),
  },
];
