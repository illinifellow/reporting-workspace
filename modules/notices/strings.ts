/**
 * @file Copy of the toast stack: the label of a toast's close button.
 */
import { defineStrings } from "@/modules/i18n";
import rawStrings from "@/modules/notices/strings.yaml";

/** The toast stack's copy. */
export interface NoticesStrings {
  /** Label and hover hint of a toast's close button. */
  close: string;
}

/** Resolves `strings.yaml` for the current language. */
export const resolveNoticesStrings = defineStrings<NoticesStrings>(
  rawStrings,
  "modules/notices/strings.yaml",
);
