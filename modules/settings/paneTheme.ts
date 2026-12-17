/**
 * Pane themes: a pane the reader set apart shows in a theme mode of its own (the report light while
 * the app stays dark). The choice is a preference (`display.paneThemes`, by pane family), so it is
 * kept in IndexedDB, synced to the account and mirrored to every window; a pane not listed follows
 * the app's theme. A switch of the app's theme clears every entry (`clearPaneThemesSaga`), so a
 * pane's own theme lasts until the next switch of the app's theme.
 */
import { settingsActions } from "@/modules/settings/reducer";
import { selectPreferences } from "@/modules/settings/selectors";
import {
  currentTheme,
  modeOfTheme,
  themeOfMode,
  type ThemeMode,
  type ThemeName,
} from "@/modules/theme";
import type { RootState } from "@/store/state";

/** Pane families with a mode of their own. */
export type PaneThemes = Readonly<Record<string, ThemeMode>>;

/**
 * @param state - Root state.
 * @returns The mode each set-apart pane family shows in.
 */
export const selectPaneThemes = (state: RootState): PaneThemes =>
  selectPreferences(state).display.paneThemes;

/**
 * @param paneThemes - The stored modes.
 * @param family - A pane family.
 * @returns The theme name the pane shows in, `undefined` while it follows the app.
 */
export const paneThemeOf = (
  paneThemes: PaneThemes,
  family: string,
): ThemeName | undefined =>
  paneThemes[family] ? themeOfMode(paneThemes[family]) : undefined;

/**
 * The modes a pane may be set to, after a change.
 *
 * @param paneThemes - The stored modes.
 * @param family - The pane family.
 * @param mode - The mode to show it in, `null` to follow the app.
 * @returns The new record; the others untouched.
 */
export const withPaneTheme = (
  paneThemes: PaneThemes,
  family: string,
  mode: ThemeMode | null,
): Record<string, ThemeMode> => {
  const next = { ...paneThemes };
  if (mode) next[family] = mode;
  else delete next[family];
  return next;
};

/**
 * The mode a toggle press sets: the opposite of what the pane shows now (its own mode, else the
 * app's).
 *
 * @param paneThemes - The stored modes.
 * @param family - The pane family.
 * @param appTheme - The app's theme now.
 * @returns The mode to set.
 */
export const flippedPaneMode = (
  paneThemes: PaneThemes,
  family: string,
  appTheme: ThemeName,
): ThemeMode =>
  (paneThemes[family] ?? modeOfTheme(appTheme)) === "light" ? "dark" : "light";

/**
 * The action that sets a pane's mode, as the Settings row would.
 *
 * @param paneThemes - The stored modes.
 * @param family - The pane family.
 * @param mode - The mode, `null` to follow the app.
 * @returns `settings/SET_PREFERENCE` for `display.paneThemes`.
 */
export const setPaneTheme = (
  paneThemes: PaneThemes,
  family: string,
  mode: ThemeMode | null,
) =>
  settingsActions.SET_PREFERENCE({
    section: "display",
    key: "paneThemes",
    value: withPaneTheme(paneThemes, family, mode),
  });

/**
 * The action a toggle press dispatches: the pane flips to the mode opposite to what it shows,
 * against the app's theme read now.
 *
 * @param paneThemes - The stored modes.
 * @param family - The pane family.
 * @returns `settings/SET_PREFERENCE` for `display.paneThemes`.
 */
export const togglePaneTheme = (paneThemes: PaneThemes, family: string) =>
  setPaneTheme(
    paneThemes,
    family,
    flippedPaneMode(paneThemes, family, currentTheme()),
  );
