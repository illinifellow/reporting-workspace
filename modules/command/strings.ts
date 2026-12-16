/**
 * Command copy, resolved per locale: titles, short names, areas, reasons, the gesture hint.
 */
import { defineStrings } from "@/modules/i18n";
import rawStrings from "@/modules/command/strings.yaml";

/** Command copy of one locale. */
export interface CommandStrings {
  titles: Record<string, string>;
  short: Record<string, string>;
  areas: Record<string, string>;
  reasons: Record<string, string>;
  unknown: string;
  /** Hint of a pointer gesture, `{modifier}` being its key (`shortcuts/config.yaml` `gestures`). */
  gesture: string;
}

/** Resolver of the command copy. */
export const resolveCommandStrings = defineStrings<CommandStrings>(
  rawStrings,
  "modules/command/strings.yaml",
);
