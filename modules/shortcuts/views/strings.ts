/**
 * Copy of Settings → Shortcuts, resolved per locale.
 */
import { defineStrings } from "@/modules/i18n";
import rawStrings from "@/modules/shortcuts/strings.yaml";

/** Shortcut-view copy of one locale. */
export interface ShortcutViewStrings {
  title: string;
  views: Record<"keyboard" | "leader" | "list", string>;
  subtitles: Record<"keyboard" | "leader" | "list", string>;
  modifiers: string;
  none: string;
  free: string;
  reserved: string;
  usage: string;
  resetLayer: string;
  keyDetails: Record<string, string>;
  leaderMap: Record<string, string>;
  list: Record<string, string>;
}

/** Resolver of the shortcut-view copy. */
export const resolveShortcutViewStrings = defineStrings<ShortcutViewStrings>(
  rawStrings,
  "modules/shortcuts/strings.yaml",
);
