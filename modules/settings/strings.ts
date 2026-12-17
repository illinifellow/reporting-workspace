/**
 * Settings copy, resolved per locale (see `strings.yaml`).
 */
import type { RankListLabels } from "@/components/ranklist";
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
    reportThemes: Record<string, string>;
    textSizes: Record<string, string>;
  };
  workflow: Record<string, string>;
  viewer: Record<string, string> & {
    rankList: RankListLabels;
    layouts: Record<string, string>;
    planes: Record<string, string>;
  };
  voice: Record<string, string> & {
    modes: Record<string, string>;
    languages: Record<string, string>;
  };
  data: Record<string, string>;
  /** States of every Reset button and the per-row reset to default. */
  resets: {
    reset: string;
    resetting: string;
    done: string;
    failed: string;
    retry: string;
    notAllowed: string;
    toDefault: string;
    modified: string;
  };
}

/** Resolver of the settings copy. */
export const resolveSettingsStrings = defineStrings<SettingsStrings>(
  rawStrings,
  "modules/settings/strings.yaml",
);
