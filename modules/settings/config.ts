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
import { ROLE_RULES } from "@/modules/guard";
import { SECTION_GLYPHS, type SectionGlyph } from "@/modules/settings/glyphs";
import { hasDistinctPairs } from "@/modules/settings/seriesOrder";
import { THEME_MODES } from "@/modules/theme/registry";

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
  "profileTitle",
  "profileOrganization",
  "profileRole",
  "reportTheme",
  "targetLayout",
  "priorLayout",
  "seriesOrder",
  "shortcuts",
  "microphone",
  "micTest",
  "voiceMode",
  "speechPause",
  "voiceLanguage",
  "demoReset",
  "worklistColumns",
] as const;

/** A named control. */
export type ControlName = (typeof CONTROL_NAMES)[number];

/** `<section>.<key>` of a preference. */
const PREFERENCE_PATH_SCHEMA = z.string().regex(/^\w+\.\w+$/);

/**
 * Named conditions a row or block may be shown under, answered by the renderer from the store
 * (`modules/settings/rows.tsx`): `singleViewer` and `multiviewer` (one viewer for every study, or
 * one per study), `ownPriorLayout` (the prior viewers keep a layout of their own).
 */
export const CONDITION_NAMES = [
  "singleViewer",
  "multiviewer",
  "ownPriorLayout",
] as const;

/** A named condition. */
export type ConditionName = (typeof CONDITION_NAMES)[number];

/**
 * Shows a row or block only while a named condition holds, or while a preference holds `equals`.
 */
const GATE_SCHEMA = z.union([
  z.enum(CONDITION_NAMES),
  z
    .object({
      preference: PREFERENCE_PATH_SCHEMA,
      equals: z.union([z.boolean(), z.string(), z.number()]),
    })
    .strict(),
]);

/**
 * What a reset row puts back. `worklistView`, `layout`, `popped`, `shortcuts` and `drafts` are
 * kept on this computer; `compareSync`, `hangingProtocol` and `seriesOrder` are groups of
 * preferences listed under `resets` in `config.yaml`; `preferences` returns every preference (of
 * one section when the row names it) to its default; `everything` runs the resets listed under
 * `resetAll`.
 */
export const RESET_SCOPES = [
  "worklistView",
  "layout",
  "popped",
  "shortcuts",
  "drafts",
  "compareSync",
  "hangingProtocol",
  "seriesOrder",
  "preferences",
  "everything",
] as const;

/** A reset scope. */
export type ResetScope = (typeof RESET_SCOPES)[number];

/** Resets made of preferences only. */
export const PREFERENCE_RESET_SCOPES = [
  "compareSync",
  "hangingProtocol",
  "seriesOrder",
] as const;

/** The role rule a row needs; failing it, the row stays in place, inert, saying why. */
const GUARD_SCHEMA = z.enum(ROLE_RULES).optional();

/** One row of a block; label and description are keys of the section's copy. */
const ROW_SCHEMA = z.discriminatedUnion("kind", [
  z
    .object({
      kind: z.literal("toggle"),
      preference: PREFERENCE_PATH_SCHEMA,
      label: z.string().min(1),
      description: z.string().min(1).optional(),
      when: GATE_SCHEMA.optional(),
      guard: GUARD_SCHEMA,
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
      guard: GUARD_SCHEMA,
    })
    .strict(),
  z
    .object({
      kind: z.enum(["readout", "action"]),
      label: z.string().min(1),
      description: z.string().min(1).optional(),
      control: z.enum(CONTROL_NAMES).optional(),
      argument: z.string().min(1).optional(),
      /** The preference the control edits: its row carries the changed mark and the reset. */
      preference: PREFERENCE_PATH_SCHEMA.optional(),
      when: GATE_SCHEMA.optional(),
      guard: GUARD_SCHEMA,
    })
    .strict(),
  z
    .object({
      kind: z.literal("reset"),
      label: z.string().min(1),
      description: z.string().min(1).optional(),
      scope: z.enum(RESET_SCOPES),
      /** For `preferences`: the one section whose preferences go back; absent: all of them. */
      section: z.enum(["display", "workflow", "viewer"]).optional(),
      /** Key prefix of a question asked first (`<confirm>Title`, `Lead`, `Confirm`, `Cancel`). */
      confirm: z.string().min(1).optional(),
      when: GATE_SCHEMA.optional(),
      guard: GUARD_SCHEMA,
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
      guard: GUARD_SCHEMA,
      rows: z.array(ROW_SCHEMA).min(1),
    })
    .strict(),
  z
    .object({
      from: z.enum(CONTROL_NAMES),
      /** The preference the control edits: its row carries the changed mark and the reset. */
      preference: PREFERENCE_PATH_SCHEMA.optional(),
      when: GATE_SCHEMA.optional(),
    })
    .strict(),
]);

/** One block of a settings section. */
export type SettingsBlock = z.infer<typeof BLOCK_SCHEMA>;

/** One section of the settings screen. */
const SECTION_SCHEMA = z
  .object({
    id: z.enum(SECTION_IDS),
    icon: z.enum(Object.keys(SECTION_GLYPHS) as [SectionGlyph]),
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
        /**
         * The theme mode a pane shows in, by pane family, apart from the app's theme, until the
         * app's theme is next switched; a pane not listed follows the app.
         */
        paneThemes: z.record(z.string(), z.enum(THEME_MODES)),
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
    voice: z
      .object({
        /** What speech becomes when listening starts. */
        mode: z.enum(["command", "dictation"]),
        /** The microphone's device id, `default` for the system's. */
        microphone: z.string().min(1),
        /** How long a pause ends a phrase, ms (one of the voice config's `endOfSpeech.pausesMs`). */
        pauseMs: z.number().int().positive(),
        /** The BCP 47 tag speech is recognised in (one of the voice config's `recognition.languages`). */
        language: z.string().min(2),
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
      saveDelayMs: z.number().int().nonnegative(),
      resets: z
        .object({
          compareSync: z.array(PREFERENCE_PATH_SCHEMA).min(1),
          hangingProtocol: z.array(PREFERENCE_PATH_SCHEMA).min(1),
          seriesOrder: z.array(PREFERENCE_PATH_SCHEMA).min(1),
        })
        .strict(),
      resetAll: z.array(z.enum(RESET_SCOPES).exclude(["everything"])).min(1),
      resetSettledMs: z.number().int().positive(),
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
      for (const [scope, paths] of Object.entries(config.resets))
        for (const path of paths)
          if (defaultOf(path) === undefined)
            fail(`resets.${scope}: no preference ${path}`);
      const ids = config.sections.map((section) => section.id);
      if (new Set(ids).size !== ids.length) fail("a section repeats");
      for (const section of config.sections)
        for (const block of section.blocks) {
          if (
            typeof block.when === "object" &&
            defaultOf(block.when.preference) === undefined
          )
            fail(`${section.id}: no preference ${block.when.preference}`);
          for (const row of "rows" in block ? block.rows : []) {
            if (
              typeof row.when === "object" &&
              defaultOf(row.when.preference) === undefined
            )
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
