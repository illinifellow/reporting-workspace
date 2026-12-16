/**
 * Stats copy, resolved per locale (see `strings.yaml`).
 */
import { defineStrings } from "@/modules/i18n";
import type { StatsRange, StatsSection } from "@/modules/stats/config";
import rawStrings from "@/modules/stats/strings.yaml";

/** Stats copy of one locale. */
export interface StatsStrings {
  title: string;
  sectionsLabel: string;
  privacy: string;
  rangeLabel: string;
  rangeTodayOnly: string;
  sections: Record<StatsSection, string>;
  leads: Record<StatsSection, string>;
  ranges: Record<StatsRange, string>;
  rangeWords: Record<StatsRange, string>;
  failed: string;
  empty: string;
  units: Record<"cases" | "case" | "min", string>;
  tiles: Record<string, string>;
  calendar: Record<string, string>;
  heatmap: Record<string, string>;
  workingDays: Record<string, string>;
  fatigue: Record<string, string>;
  today: Record<string, string>;
  slower: Record<string, string> & { regions: Record<string, string> };
  /** ISO weekdays 1–7, Monday first. */
  weekdays: string[];
  /** Month names, January first. */
  months: string[];
}

/** Resolver of the Stats copy. */
export const resolveStatsStrings = defineStrings<StatsStrings>(
  rawStrings,
  "modules/stats/strings.yaml",
);
