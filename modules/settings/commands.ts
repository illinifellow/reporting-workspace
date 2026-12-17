/**
 * Commands of the settings screen and the profile: open settings at a section, close them, change
 * one preference (the switches and choices of Settings), step the text size, switch or pick the
 * theme, sign out.
 */
import {
  LuALargeSmall,
  LuListOrdered,
  LuLogOut,
  LuSlidersHorizontal,
  LuSunMoon,
  LuToggleRight,
  LuX,
} from "react-icons/lu";
import { z } from "zod";
import { ThemeFlipGlyph } from "@/modules/theme/flipglyph";
import type {
  CommandContext,
  CommandDescriptor,
  CommandIcon,
} from "@/modules/command/types";
import {
  PREFERENCES_SCHEMA,
  SETTINGS_CONFIG,
  type SettingsSection,
} from "@/modules/settings/config";
import { THEME_CONFIG, THEME_NAMES, type ThemeName } from "@/modules/theme";
import { SECTION_GLYPHS } from "@/modules/settings/glyphs";
import { settingsActions } from "@/modules/settings/reducer";
import {
  changeEntry,
  firstFreePair,
  moveEntry,
  orderIndex,
  type SeriesPair,
} from "@/modules/settings/seriesOrder";
import { userActions } from "@/modules/user/reducer";
import { workstationActions } from "@/modules/workstation/reducer";

/** Icons of the settings sections, shared by the screen's navigation, in screen order. */
export const SECTION_ICONS = Object.fromEntries(
  SETTINGS_CONFIG.sections.map(({ id, icon }) => [id, SECTION_GLYPHS[icon]]),
) as Readonly<Record<SettingsSection, CommandIcon>>;

const sectionCommand = (section: SettingsSection): CommandDescriptor => ({
  id: `settings.${section}`,
  area: "settings",
  icon: SECTION_ICONS[section],
  run: () => [
    settingsActions.OPEN_SECTION(section),
    workstationActions.OPEN_SCREEN("settings"),
  ],
});

/** Sections whose switches and choices voice may set (the profile's are not the reader's to say). */
const SPOKEN_SECTIONS = ["display", "workflow", "viewer", "voice"] as const;

/**
 * Every preference set by a switch or a choice, as `<section>.<key>` with its value's schema.
 */
const SCALAR_PREFERENCES = SPOKEN_SECTIONS.flatMap((section) =>
  Object.entries(PREFERENCES_SCHEMA.shape[section].shape).flatMap(
    ([key, schema]) =>
      schema instanceof z.ZodBoolean || schema instanceof z.ZodEnum
        ? [{ path: `${section}.${key}`, section, key, schema }]
        : [],
  ),
);

/**
 * @param path - `<section>.<key>` of a preference.
 * @returns Whether `settings.set` sets it (a switch or a choice of a spoken section).
 */
export const isSettable = (path: string): boolean =>
  SCALAR_PREFERENCES.some((preference) => preference.path === path);

/** Arguments of `settings.set`: one preference and its new value. */
const SET_ARGS = z.union(
  SCALAR_PREFERENCES.map(({ path, schema }) =>
    z.object({ preference: z.literal(path), value: schema }).strict(),
  ),
);

/** The text sizes, smallest first. */
const TEXT_SIZES = PREFERENCES_SCHEMA.shape.display.shape.textSize.options;

/** Arguments of `settings.textSize`: a size, or a step from the current one. */
const TEXT_SIZE_ARGS = z
  .object({
    size: z.enum(TEXT_SIZES).optional(),
    step: z.enum(["larger", "smaller"]).optional(),
  })
  .strict()
  .refine((args) => Boolean(args.size || args.step), "a size or a step");

/** A place in the series order: 1 is the top, -1 the last. */
const ORDER_POSITION = z
  .number()
  .int()
  .min(-1)
  .max(20)
  .refine((value) => value !== 0, "1 is the top, -1 the last")
  .describe("Place in the series order: 1 is the top, 2 the next, -1 the last");

/** A plane of the series order. */
const ORDER_PLANE = z.enum(SETTINGS_CONFIG.planes as [string, ...string[]]);

/** A weighting of the series order. */
const ORDER_WEIGHTING = z.enum(
  SETTINGS_CONFIG.weightings as [string, ...string[]],
);

/** Arguments of `settings.seriesOrder.move`. */
const ORDER_MOVE_ARGS = z
  .object({
    position: ORDER_POSITION,
    direction: z.enum(["up", "down"]),
    places: z
      .number()
      .int()
      .min(1)
      .max(20)
      .optional()
      .describe("How many places; one by default"),
  })
  .strict();

/** Arguments of `settings.seriesOrder.change`. */
const ORDER_CHANGE_ARGS = z
  .object({
    position: ORDER_POSITION,
    plane: ORDER_PLANE.optional(),
    weighting: ORDER_WEIGHTING.optional(),
  })
  .strict()
  .refine(
    (args) => Boolean(args.plane || args.weighting),
    "a plane or a weighting",
  );

/** Arguments of `settings.seriesOrder.add`. */
const ORDER_ADD_ARGS = z
  .object({
    plane: ORDER_PLANE.optional(),
    weighting: ORDER_WEIGHTING.optional(),
  })
  .strict();

/** Arguments of `settings.seriesOrder.remove`. */
const ORDER_REMOVE_ARGS = z.object({ position: ORDER_POSITION }).strict();

/**
 * @param context - The command context.
 * @returns The reader's series order.
 */
const seriesOrderOf = (context: CommandContext): SeriesPair[] =>
  context.preferences.viewer.seriesOrder;

/**
 * @param value - The new series order.
 * @returns The action that stores it.
 */
const storeOrder = (value: SeriesPair[]) =>
  settingsActions.SET_PREFERENCE({
    section: "viewer",
    key: "seriesOrder",
    value,
  });

/**
 * @param args - `settings.seriesOrder.move` arguments.
 * @param context - The command context.
 * @returns The moved order, or the reason it cannot move.
 */
const movedOrder = (args: unknown, context: CommandContext) => {
  const {
    position,
    direction,
    places = 1,
  } = args as z.infer<typeof ORDER_MOVE_ARGS>;
  return moveEntry(
    seriesOrderOf(context),
    position,
    direction === "up" ? -places : places,
  );
};

/**
 * @param args - `settings.seriesOrder.change` arguments.
 * @param context - The command context.
 * @returns The changed order, or the reason it cannot change.
 */
const changedOrder = (args: unknown, context: CommandContext) => {
  const { position, plane, weighting } = args as z.infer<
    typeof ORDER_CHANGE_ARGS
  >;
  return changeEntry(seriesOrderOf(context), position, {
    ...(plane ? { plane } : {}),
    ...(weighting ? { weighting } : {}),
  });
};

/**
 * @param args - `settings.seriesOrder.add` arguments.
 * @param context - The command context.
 * @returns The order with the new entry at its end, or the reason none can be added.
 */
const addedOrder = (args: unknown, context: CommandContext) => {
  const { plane, weighting } = args as z.infer<typeof ORDER_ADD_ARGS>;
  const order = seriesOrderOf(context);
  const planes = plane ? [plane] : SETTINGS_CONFIG.planes;
  const weightings = weighting ? [weighting] : SETTINGS_CONFIG.weightings;
  const pair = firstFreePair(order, planes, weightings);
  return pair ? [...order, pair] : "pairTaken";
};

/**
 * @param args - `settings.seriesOrder.remove` arguments.
 * @param context - The command context.
 * @returns The order without the entry, or the reason it cannot go.
 */
const removedOrder = (args: unknown, context: CommandContext) => {
  const order = seriesOrderOf(context);
  const index = orderIndex(
    order.length,
    (args as z.infer<typeof ORDER_REMOVE_ARGS>).position,
  );
  if (index === null) return "noSuchEntry";
  return order.length > 1
    ? order.filter((_entry, at) => at !== index)
    : "orderLimit";
};

/**
 * A command editing the series order of Settings → Viewer: refused with the edit's reason, run as
 * the stored new order.
 *
 * @param id - Command id.
 * @param args - Its arguments.
 * @param edit - Makes the new order, or the reason it cannot be made.
 * @returns The descriptor.
 */
const orderCommand = (
  id: string,
  args: z.ZodType,
  edit: (args: unknown, context: CommandContext) => SeriesPair[] | string,
): CommandDescriptor => ({
  id,
  area: "settings",
  icon: LuListOrdered,
  palette: false,
  args,
  when: (context, given) => {
    if (!given) return "noTarget";
    const next = edit(given, context);
    return typeof next === "string" ? next : null;
  },
  run: (given, context) => storeOrder(edit(given, context) as SeriesPair[]),
});

/** The settings and profile commands. */
export const SETTINGS_COMMANDS: readonly CommandDescriptor[] = [
  {
    id: "settings.open",
    guard: "settings.own",
    area: "settings",
    icon: LuSlidersHorizontal,
    // A toggle: open settings, or back to the workspace when they are open.
    run: (_args, context) =>
      workstationActions.OPEN_SCREEN(
        context.screen === "settings" ? "workspace" : "settings",
      ),
  },
  ...(Object.keys(SECTION_ICONS) as SettingsSection[]).map(sectionCommand),
  {
    id: "settings.close",
    area: "settings",
    icon: LuX,
    when: (context) => (context.screen === "workspace" ? "alreadyOpen" : null),
    run: () => workstationActions.OPEN_SCREEN("workspace"),
  },
  {
    id: "settings.set",
    area: "settings",
    icon: LuToggleRight,
    palette: false,
    args: SET_ARGS,
    run: (args) => {
      const { preference, value } = args as {
        preference: string;
        value: unknown;
      };
      const [section, key] = preference.split(".");
      return settingsActions.SET_PREFERENCE({
        section,
        key,
        value,
      } as Parameters<typeof settingsActions.SET_PREFERENCE>[0]);
    },
  },
  {
    id: "settings.textSize",
    area: "settings",
    icon: LuALargeSmall,
    palette: false,
    args: TEXT_SIZE_ARGS,
    when: (context, args) => {
      const { size, step } = args as z.infer<typeof TEXT_SIZE_ARGS>;
      const index = TEXT_SIZES.indexOf(context.preferences.display.textSize);
      if (size) return null;
      const next = index + (step === "larger" ? 1 : -1);
      return next < 0 || next >= TEXT_SIZES.length ? "textSizeLimit" : null;
    },
    run: (args, context) => {
      const { size, step } = args as z.infer<typeof TEXT_SIZE_ARGS>;
      const index = TEXT_SIZES.indexOf(context.preferences.display.textSize);
      return settingsActions.SET_PREFERENCE({
        section: "display",
        key: "textSize",
        value: size ?? TEXT_SIZES[index + (step === "larger" ? 1 : -1)],
      });
    },
  },
  orderCommand("settings.seriesOrder.move", ORDER_MOVE_ARGS, movedOrder),
  orderCommand("settings.seriesOrder.change", ORDER_CHANGE_ARGS, changedOrder),
  orderCommand("settings.seriesOrder.add", ORDER_ADD_ARGS, addedOrder),
  orderCommand("settings.seriesOrder.remove", ORDER_REMOVE_ARGS, removedOrder),
  {
    id: "profile.setTheme",
    area: "profile",
    icon: LuSunMoon,
    palette: false,
    args: z
      .object({
        theme: z
          .enum(THEME_NAMES as [ThemeName, ...ThemeName[]])
          .describe(
            THEME_CONFIG.themes
              .map((theme) => `${theme.name} is ${theme.mode}`)
              .join(", "),
          ),
      })
      .strict(),
    run: (args) =>
      settingsActions.SET_THEME((args as { theme: ThemeName }).theme),
  },
  {
    id: "profile.toggleTheme",
    area: "profile",
    icon: ThemeFlipGlyph,
    run: () => settingsActions.TOGGLE_THEME(),
  },
  {
    id: "profile.signOut",
    area: "profile",
    icon: LuLogOut,
    pending: (state) => state.user.requests.deleteSession === "pending",
    run: () => userActions.ASK_SIGN_OUT(),
  },
];
