/**
 * Copy of the report pane, resolved per locale.
 */
import { defineStrings } from "@/modules/i18n";
import rawStrings from "@/modules/report/strings.yaml";

/** Report copy of one locale. */
export interface ReportStrings {
  toolbarLabel: string;
  /** Accessible name of the report's text area. */
  editorLabel: string;
  /** Accessible name of the character counter (`{count}`, `{limit}`). */
  counterLabel: string;
  /** Accessible name and hover hint of the field's copy button. */
  copyButton: string;
  /** The same once the text is copied. */
  copiedButton: string;
  /** Accessible name of the toolbar's three-dot menu, where the groups the pane cannot hold go. */
  toolbarMore: string;
  /** Hover hint of that menu. */
  toolbarMoreHint: string;
  loading: string;
  loadFailed: string;
  emptyCaption: string;
  keyImage: { alt: string; move: string; remove: string; uploading: string };
  strip: Record<string, string>;
  reasons: Record<string, string>;
  segment: Record<string, string>;
  toasts: Record<string, string>;
  footer: Record<string, string>;
  panels: Record<string, string>;
  history: {
    loading: string;
    empty: string;
    failed: string;
    more: string;
    restore: string;
    restoreSigned: string;
    /** Marks of the newest version and of the one on view in the list. */
    current: string;
    shown: string;
    /** The question asked at the first edit of a past version. */
    continue: { title: string; lead: string; confirm: string; cancel: string };
    you: string;
    today: string;
    yesterday: string;
    kinds: Record<string, string>;
    summary: Record<string, string>;
  };
  conflict: Record<string, string>;
}

/** Resolver of the report copy. */
export const resolveReportStrings = defineStrings<ReportStrings>(
  rawStrings,
  "modules/report/strings.yaml",
);
