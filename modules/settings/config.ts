/**
 * Settings configuration: `modules/settings/config.yaml` parsed and validated once.
 *
 * The preference defaults, the sections of the screen with their widths and rows, and the choices
 * each control offers. Every `preference` a row names is checked against the defaults here, so a
 * mistyped key fails at load.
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

/** Widths a section's tile may grow to (see `config.yaml` → `sections`). */
export const SECTION_WIDTHS = ["reading", "content", "full"] as const;

/** Named controls a row may draw (registered in `modules/settings/controls.tsx`). */
export const CONTROL_NAMES = [
  "identity",
  "profileName",
  "profileHandle",
  "profileRole",
  "signOut",
  "theme",
  "targetLayout",
  "priorLayout",
  "seriesOrder",
  "shortcuts",
  "microphone",
  "voiceMode",
  "pushToTalk",
  "speechPause",
  "voiceProvider",
  "localReset",
  "demoReset",
] as const;

/** A named control. */
export type ControlName = (typeof CONTROL_NAMES)[number];

/** `<section>.<key>` of a preference. */
const PREFERENCE_PATH_SCHEMA = z.string().regex(/^\w+\.\w+$/);

/** Shows a row or section only while a preference holds `equals`. */
const GATE_SCHEMA = z
  .object({
    preference: PREFERENCE_PATH_SCHEMA,
    equals: z.union([z.boolean(), z.string(), z.number()]),
  })
  .strict();

/** One row of a block; label and description are keys of the section's copy. */
const ROW_SCHEMA = z.discriminatedUnion("kind", [
  z
    .object({
      kind: z.literal("toggle"),
      preference: PREFERENCE_PATH_SCHEMA,
      label: z.string().min(1),
      description: z.string().min(1).optional(),
      when: GATE_SCHEMA.optional(),
    })
    .strict(),
  z
    .object({
      kind: z.literal("choice"),
      preference: PREFERENCE_PATH_SCHEMA,
      label: z.string().min(1),
      description: z.string().min(1).optional(),
      options: z.string().min(1),
      optionLabels: z.string().min(1),
      when: GATE_SCHEMA.optional(),
    })
    .strict(),
  z
    .object({
      kind: z.enum(["readout", "action"]),
      label: z.string().min(1),
      description: z.string().min(1).optional(),
      control: z.enum(CONTROL_NAMES).optional(),
      argument: z.string().min(1).optional(),
      when: GATE_SCHEMA.optional(),
    })
    .strict(),
]);

/** One row of a settings block. */
export type SettingsRow = z.infer<typeof ROW_SCHEMA>;

/** A row's or block's visibility gate. */
export type SettingsGate = z.infer<typeof GATE_SCHEMA>;

/** A block: a heading over rows, or a named control drawn whole. */
const BLOCK_SCHEMA = z.union([
  z
    .object({
      heading: z.string().min(1).optional(),
      when: GATE_SCHEMA.optional(),
      rows: z.array(ROW_SCHEMA).min(1),
    })
    .strict(),
  z
    .object({ from: z.enum(CONTROL_NAMES), when: GATE_SCHEMA.optional() })
    .strict(),
]);

/** One block of a settings section. */
export type SettingsBlock = z.infer<typeof BLOCK_SCHEMA>;

/** One section of the settings screen. */
const SECTION_SCHEMA = z
  .object({
    id: z.enum(SECTION_IDS),
    width: z.enum(SECTION_WIDTHS),
    disabled: z.string().min(1).optional(),
    blocks: z.array(BLOCK_SCHEMA).min(1),
  })
  .strict();

/** One section of the settings screen, as configured. */
export type SettingsSectionConfig = z.infer<typeof SECTION_SCHEMA>;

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
      sections: z.array(SECTION_SCHEMA).min(1),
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
      speechPauseSeconds: z.number().positive(),
      saveDelayMs: z.number().int().nonnegative(),
    })
    .strict()
    .refine(
      (config) =>
        config.defaults.viewer.targetLayout in config.layouts &&
        config.defaults.viewer.priorLayout in config.layouts,
      { message: "default layouts must be listed in layouts" },
    )
    .superRefine((config, context) => {
      const defaultOf = (path: string) => {
        const [section, key] = path.split(".");
        return (config.defaults as Record<string, Record<string, unknown>>)[
          section
        ]?.[key];
      };
      const fail = (message: string) =>
        context.addIssue({ code: "custom", message });
      const ids = config.sections.map((section) => section.id);
      if (new Set(ids).size !== ids.length) fail("a section repeats");
      for (const section of config.sections)
        for (const block of section.blocks) {
          if (block.when && defaultOf(block.when.preference) === undefined)
            fail(`${section.id}: no preference ${block.when.preference}`);
          for (const row of "rows" in block ? block.rows : []) {
            if (row.when && defaultOf(row.when.preference) === undefined)
              fail(`${section.id}: no preference ${row.when.preference}`);
            if (
              row.kind === "toggle" &&
              typeof defaultOf(row.preference) !== "boolean"
            )
              fail(
                `${section.id}: ${row.preference} is not an on/off preference`,
              );
            if (row.kind === "choice") {
              const options = (config as Record<string, unknown>)[row.options];
              if (typeof defaultOf(row.preference) !== "string")
                fail(
                  `${section.id}: ${row.preference} is not a choice preference`,
                );
              if (!options || typeof options !== "object")
                fail(`${section.id}: no option map ${row.options}`);
            }
          }
        }
    }),
  rawSettingsConfig,
  "modules/settings/config.yaml",
);
