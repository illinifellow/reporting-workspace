/**
 * Settings copy, resolved per locale (see `strings.yaml`).
 */
import { defineStrings } from "@/modules/i18n";
import rawStrings from "@/modules/settings/strings.yaml";

/** Settings copy of one locale: nested blocks of plain strings. */
export interface SettingsStrings {
  title: string;
  sectionsLabel: string;
  back: string;
  sections: Record<string, string>;
  profile: Record<string, string>;
  display: Record<string, string> & {
    themes: Record<string, string>;
    textSizes: Record<string, string>;
  };
  workflow: Record<string, string>;
  viewer: Record<string, string> & {
    orderable: Record<
      "drag" | "moveUp" | "moveDown" | "remove" | "add",
      string
    >;
    layouts: Record<string, string>;
    planes: Record<string, string>;
  };
  voice: Record<string, string> & { modes: Record<string, string> };
  data: Record<string, string>;
}

/** Resolver of the settings copy. */
export const resolveSettingsStrings = defineStrings<SettingsStrings>(
  rawStrings,
  "modules/settings/strings.yaml",
);
