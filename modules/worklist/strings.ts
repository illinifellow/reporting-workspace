/**
 * Worklist copy, resolved per locale (see `strings.yaml`).
 */
import { defineStrings } from "@/modules/i18n";
import rawStrings from "@/modules/worklist/strings.yaml";

/** Worklist copy of one locale. */
export interface WorklistStrings {
  search: string;
  /** Name of the search box's clear button. */
  searchClear: string;
  tabs: Record<string, string>;
  statuses: Record<string, string>;
  regions: Record<string, string>;
  modality: string;
  priors: string;
  onePrior: string;
  noPriors: string;
  columns: Record<string, string>;
  sortBy: string;
  open: string;
  yesterday: string;
  daysAgo: string;
  justNow: string;
  minutesAgo: string;
  hoursAgo: string;
  edited: string;
  scanned: string;
  empty: { title: string; body: string };
  noMatches: { title: string; body: string };
  failed: { title: string; body: string; retry: string };
  unreadFact: string;
}

/** Resolver of the worklist copy. */
export const resolveWorklistStrings = defineStrings<WorklistStrings>(
  rawStrings,
  "modules/worklist/strings.yaml",
);
