/**
 * The generic commands on the live screen map: whatever a pointer or a keyboard can do to a
 * control on screen, for the requests no other command covers. Voice offers them with the map
 * (`snapshot.ts`); they are left out of the palette.
 *
 * A step is available only while its target is on screen and enabled; a control named by an
 * unsafe word (Sign, Delete…) is never pressed here, its own command acts instead.
 */
import {
  LuFocus,
  LuGripVertical,
  LuKeyboard,
  LuMousePointerClick,
  LuScrollText,
  LuTextCursor,
  LuToggleRight,
} from "react-icons/lu";
import { z } from "zod";
import type {
  CommandContext,
  CommandDescriptor,
} from "@/modules/command/types";
import { isPaneId } from "@/modules/workstation/panes";
import { controlBlock, type UiAction } from "@/modules/uimap/perform";
import { uimapActions } from "@/modules/uimap/reducer";
import { findControl, findRegion, findSeam } from "@/modules/uimap/snapshot";

/** A control's id from the map. */
const CONTROL_ID = z
  .string()
  .min(3)
  .max(200)
  .describe("Id of a control of the screen map (ui.controls)");

/**
 * The surface a generic step lands on: the pane its target sits in.
 *
 * @param args - Arguments with `id` or `region` (`<area>/…`) or `area`.
 * @returns `pane.<area>` for a pane, the area for a screen, `null` without one.
 */
const surfaceOf = (args: unknown): string | null => {
  const { id, region, area } = (args ?? {}) as {
    id?: string;
    region?: string;
    area?: string;
  };
  const name = area ?? (id ?? region)?.split("/")[0];
  if (!name) return null;
  return isPaneId(name) ? `pane.${name}` : name;
};

/**
 * Builds a generic command.
 *
 * @param id - Command id.
 * @param icon - Glyph.
 * @param args - Argument schema.
 * @param when - Availability over the arguments.
 * @param action - The page action of the arguments.
 * @returns The descriptor.
 */
const uiCommand = <Schema extends z.ZodType>(
  id: string,
  icon: CommandDescriptor["icon"],
  args: Schema,
  when: (args: z.infer<Schema>, context: CommandContext) => string | null,
  action: (args: z.infer<Schema>) => UiAction,
): CommandDescriptor => ({
  id,
  area: "general",
  icon,
  palette: false,
  args,
  surface: surfaceOf,
  when: (context, given) =>
    given ? when(given as z.infer<Schema>, context) : "noTarget",
  run: (given) => uimapActions.ACT(action(given as z.infer<Schema>)),
});

/** Arguments of `ui.scroll`. */
const SCROLL_ARGS = z
  .object({
    region: z
      .string()
      .optional()
      .describe("Id of a scroll region (ui.regions)"),
    area: z
      .string()
      .optional()
      .describe(
        "A pane or screen whose main region scrolls: worklist, report, voice, settings, stats",
      ),
    direction: z.enum(["up", "down"]).optional(),
    amount: z
      .union([z.enum(["line", "half", "page"]), z.number().positive().max(20)])
      .optional()
      .describe(
        "How far: a line, half a page, a page (default) or a number of pages",
      ),
    to: z
      .enum(["top", "bottom"])
      .optional()
      .describe("Scroll to an end instead"),
  })
  .strict();

/** The generic commands. */
export const UIMAP_COMMANDS: readonly CommandDescriptor[] = [
  uiCommand(
    "ui.activate",
    LuMousePointerClick,
    z.object({ id: CONTROL_ID }).strict(),
    ({ id }) => controlBlock(id, true),
    ({ id }) => ({ kind: "activate", id }),
  ),
  uiCommand(
    "ui.setValue",
    LuToggleRight,
    z
      .object({
        id: CONTROL_ID,
        value: z
          .union([z.string().max(500), z.number(), z.boolean()])
          .describe(
            "The new value: text, a number, an option's name, or true/false for a switch",
          ),
      })
      .strict(),
    ({ id }) => controlBlock(id, true),
    ({ id, value }) => ({ kind: "setValue", id, value }),
  ),
  uiCommand(
    "ui.scroll",
    LuScrollText,
    SCROLL_ARGS,
    (args, context) =>
      findRegion({
        region: args.region,
        area: args.area ?? (args.region ? undefined : context.focusedPane),
      })
        ? null
        : "noSuchRegion",
    (args) => ({ kind: "scroll", ...args }),
  ),
  uiCommand(
    "ui.focus",
    LuFocus,
    z.object({ id: CONTROL_ID }).strict(),
    ({ id }) => (findControl(id) ? null : "controlGone"),
    ({ id }) => ({ kind: "focus", id }),
  ),
  uiCommand(
    "ui.drag",
    LuGripVertical,
    z
      .object({
        id: z
          .string()
          .min(3)
          .max(200)
          .describe("Id of a seam (ui.seams) or a control"),
        dx: z
          .number()
          .min(-4000)
          .max(4000)
          .describe("Pixels right; negative: left"),
        dy: z
          .number()
          .min(-4000)
          .max(4000)
          .describe("Pixels down; negative: up"),
      })
      .strict(),
    ({ id }) => (findSeam(id) || findControl(id) ? null : "controlGone"),
    ({ id, dx, dy }) => ({ kind: "drag", id, dx, dy }),
  ),
  uiCommand(
    "ui.type",
    LuTextCursor,
    z.object({ text: z.string().min(1).max(2000) }).strict(),
    () => null,
    ({ text }) => ({ kind: "type", text }),
  ),
  uiCommand(
    "ui.key",
    LuKeyboard,
    z
      .object({
        chord: z
          .string()
          .min(1)
          .max(40)
          .describe(
            "A key or chord: Escape, Enter, ArrowDown, Mod+K, Shift+Tab",
          ),
      })
      .strict(),
    () => null,
    ({ chord }) => ({ kind: "key", chord }),
  ),
];
