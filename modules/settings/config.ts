/**
 * Settings configuration: `modules/settings/config.yaml` parsed and validated once.
 *
 * The preference defaults, the sections of the screen and the choices each control offers.
 */
import { z } from "zod";
import { parseConfig } from "@/config";
import rawSettingsConfig from "@/modules/settings/config.yaml";
import { hasDistinctPairs } from "@/modules/settings/seriesOrder";

/** Sections of the settings screen. */
export const SECTION_IDS = [
  "profile",
  "display",
  "workflow",
  "viewer",
  "shortcuts",
  "voice",
  "data",
] as const;

/** A section id. */
export type SettingsSection = (typeof SECTION_IDS)[number];

/** One entry of a series order. */
const SERIES_ENTRY_SCHEMA = z
  .object({ plane: z.string().min(1), weighting: z.string().min(1) })
  .strict();

/** Every preference, with its type. */
export const PREFERENCES_SCHEMA = z
  .object({
    display: z
      .object({
        bionicReading: z.boolean(),
        textSize: z.enum(["small", "medium", "large"]),
      })
      .strict(),
    workflow: z
      .object({
        pinActiveCase: z.boolean(),
        autoNext: z.boolean(),
        fixLookalikeLetters: z.boolean(),
      })
      .strict(),
    viewer: z
      .object({
        multiviewer: z.boolean(),
        autoCompare: z.boolean(),
        autoSync: z.boolean(),
        targetLayout: z.string(),
        useLayoutEverywhere: z.boolean(),
        priorLayout: z.string(),
        seriesOrder: z
          .array(SERIES_ENTRY_SCHEMA)
          .refine(hasDistinctPairs, "A plane and weighting pair repeats"),
        useOrderEverywhere: z.boolean(),
      })
      .strict(),
    profile: z
      .object({
        likeness: z.boolean(),
        redraws: z.record(z.string(), z.number().int().nonnegative()),
      })
      .strict(),
  })
  .strict();

/** The preferences. */
export type Preferences = z.infer<typeof PREFERENCES_SCHEMA>;

/** One series-order entry. */
export type SeriesOrderEntry = z.infer<typeof SERIES_ENTRY_SCHEMA>;

/** The validated configuration. */
export const SETTINGS_CONFIG = parseConfig(
  z
    .object({
      sections: z.array(z.enum(SECTION_IDS)).min(1),
      defaults: PREFERENCES_SCHEMA,
      textSizes: z
        .object({
          small: z.number().positive(),
          medium: z.number().positive(),
          large: z.number().positive(),
        })
        .strict(),
      layouts: z.record(
        z.string(),
        z
          .object({
            rows: z.number().int().positive(),
            columns: z.number().int().positive(),
          })
          .strict(),
      ),
      planes: z.array(z.string()).min(1),
      weightings: z.array(z.string()).min(1),
      saveDelayMs: z.number().int().nonnegative(),
    })
    .strict()
    .refine(
      (config) =>
        config.defaults.viewer.targetLayout in config.layouts &&
        config.defaults.viewer.priorLayout in config.layouts,
      { message: "default layouts must be listed in layouts" },
    ),
  rawSettingsConfig,
  "modules/settings/config.yaml",
);
