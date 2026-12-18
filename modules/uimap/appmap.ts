/**
 * The map of the whole application for voice: every place a pointer can reach, also when it is
 * not on screen now, read from the application's own declarative sources (the settings screen's
 * sections and rows, the panes of the workstation, the avatar menu). Each entry names the place,
 * the path to it, and how to act on it: a command that does it directly, or the command that opens
 * the place followed by an action on the control that then shows (`ui.*` over the fresh screen
 * map). Nothing here is a hand-kept list of features.
 */
import { DEFAULT_LOCALE } from "@/modules/i18n";
import { SETTINGS_CONFIG } from "@/modules/settings/config";
import { resolveSettingsStrings } from "@/modules/settings/strings";
import { USER_MENU } from "@/modules/user/menu/config";
import { PANE_IDS } from "@/modules/workstation/panes";

/** One reachable place: `<path> = <how>`. */
export type AppMapEntry = string;

/**
 * Builds the map.
 *
 * @param locale - Locale of the names (the settings copy); the default locale when not given.
 * @returns Entries such as `Settings › Display › Bionic reading (switch) = settings.set
 *   {"preference":"display.bionicReading"}` or `Settings › Profile › Title (action) = settings.profile,
 *   then press it on screen`.
 */
export const buildAppMap = (locale = DEFAULT_LOCALE): AppMapEntry[] => {
  const strings = resolveSettingsStrings(locale);
  const entries: AppMapEntry[] = PANE_IDS.map(
    (pane) => `Pane ${pane} = dock.show {"pane":"${pane}"}`,
  );
  for (const section of SETTINGS_CONFIG.sections) {
    const copy = (strings[section.id as keyof typeof strings] ?? {}) as Record<
      string,
      unknown
    >;
    const place = `${strings.title} › ${strings.sections[section.id] ?? section.id}`;
    entries.push(`${place} = settings.${section.id}`);
    for (const block of section.blocks) {
      if (!("rows" in block)) {
        entries.push(
          `${place} › ${block.from} = settings.${section.id}, then act on screen`,
        );
        continue;
      }
      for (const row of block.rows) {
        const label =
          typeof copy[row.label] === "string" ? copy[row.label] : row.label;
        const name = `${place} › ${label}`;
        if ((row.kind === "toggle" || row.kind === "choice") && row.preference)
          entries.push(
            `${name} (${row.kind === "toggle" ? "switch" : "choice"}) = settings.set {"preference":"${row.preference}"}`,
          );
        else if (row.kind !== "readout")
          entries.push(
            `${name} (${row.kind}) = settings.${section.id}, then press it on screen`,
          );
      }
    }
  }
  for (const group of USER_MENU.groups)
    for (const row of group.rows)
      entries.push(`Avatar menu › ${row.label} = ${row.command}`);
  return entries;
};

/** The map in the default locale, built once. */
let builtMap: AppMapEntry[] | null = null;

/**
 * The map, built on first use.
 *
 * @returns The entries.
 */
export const appMap = (): AppMapEntry[] => (builtMap ??= buildAppMap());
