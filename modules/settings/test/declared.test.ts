/**
 * The declared settings screen: every copy key a section, block or row names exists in every
 * locale, and a gated row is drawn only while its preference holds the value. Breaks if a row is
 * added to `config.yaml` without its copy (the row would show an empty label) or if the prior
 * viewers' rows stop following "Use this layout in every viewer".
 */
import { SETTINGS_CONFIG } from "@/modules/settings/config";
import { isShown } from "@/modules/settings/rows";
import rawStrings from "@/modules/settings/strings.yaml";

/** Copy of every locale, by section. */
const LOCALES = rawStrings as unknown as Record<
  string,
  Record<string, Record<string, unknown>>
>;

describe("declared settings", () => {
  it("names only copy keys that exist in every locale", () => {
    const missing: string[] = [];
    for (const [locale, strings] of Object.entries(LOCALES))
      for (const section of SETTINGS_CONFIG.sections) {
        const copy = strings[section.id] ?? {};
        const keys = [section.disabled];
        for (const block of section.blocks)
          if ("rows" in block) {
            keys.push(block.heading);
            for (const row of block.rows)
              keys.push(
                row.label,
                row.description,
                row.kind === "choice" ? row.optionLabels : undefined,
              );
          }
        for (const key of keys)
          if (key && copy[key] === undefined)
            missing.push(`${locale}.${section.id}.${key}`);
      }
    expect(missing).toEqual([]);
  });

  it("draws the prior viewers' layout only while every viewer does not share one", () => {
    const viewer = SETTINGS_CONFIG.sections.find(({ id }) => id === "viewer");
    const prior = viewer?.blocks.find(
      (block) => "rows" in block && block.heading === "priorHeading",
    );
    const preferences = (useLayoutEverywhere: boolean) => ({
      ...SETTINGS_CONFIG.defaults,
      viewer: { ...SETTINGS_CONFIG.defaults.viewer, useLayoutEverywhere },
    });
    expect(isShown(preferences(true), prior?.when)).toBe(false);
    expect(isShown(preferences(false), prior?.when)).toBe(true);
  });
});
