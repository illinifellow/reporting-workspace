/**
 * Copy of the report pane, resolved per locale.
 */
import { defineStrings } from "@/modules/i18n";
import rawStrings from "@/modules/report/strings.yaml";

/** Report copy of one locale. */
export interface ReportStrings {
  toolbarLabel: string;
  loading: string;
  loadFailed: string;
  emptyCaption: string;
  keyImage: { alt: string; move: string; remove: string; uploading: string };
  strip: Record<string, string>;
  reasons: Record<string, string>;
  segment: Record<string, string>;
  toasts: {
    keyImageRemoved: string;
    undo: string;
    keptLocally: string;
    reachedServer: string;
  };
}

/** Resolver of the report copy. */
export const resolveReportStrings = defineStrings<ReportStrings>(
  rawStrings,
  "modules/report/strings.yaml",
);
