/**
 * Commands of the settings screen and the profile: open settings at a section, close them, change
 * one preference (the switches and choices of Settings), step the text size, switch or pick the
 * theme, sign out.
 */
import {
  LuALargeSmall,
  LuLogOut,
  LuSlidersHorizontal,
  LuSunMoon,
  LuToggleRight,
  LuX,
} from "react-icons/lu";
import { z } from "zod";
import type { CommandDescriptor, CommandIcon } from "@/modules/command/types";
import {
  PREFERENCES_SCHEMA,
  SETTINGS_CONFIG,
  type SettingsSection,
} from "@/modules/settings/config";
import { THEME_CONFIG, THEME_NAMES, type ThemeName } from "@/modules/theme";
import { SECTION_GLYPHS } from "@/modules/settings/glyphs";
import { settingsActions } from "@/modules/settings/reducer";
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
    icon: LuSunMoon,
    run: () => settingsActions.TOGGLE_THEME(),
  },
  {
    id: "profile.signOut",
    area: "profile",
    icon: LuLogOut,
    run: () => userActions.DELETE_SESSION(),
  },
];
