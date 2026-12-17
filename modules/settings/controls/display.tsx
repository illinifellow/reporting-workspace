/**
 * Display controls: the theme chips (Graphite or Milk), which save through the theme module
 * rather than a preference and say so in the status bar; and the report's own theme (same as the
 * app, light or dark), a preference (`display.paneThemes`).
 */
import Radios from "@/components/radios";
import { useStrings } from "@/modules/i18n";
import { selectPaneThemes, setPaneTheme } from "@/modules/settings/paneTheme";
import { resolveSettingsStrings } from "@/modules/settings/strings";
import { statusActions } from "@/modules/status/reducer";
import { THEME_MODES, THEME_NAMES, useTheme } from "@/modules/theme";
import { useAppDispatch, useAppSelector } from "@/store/hooks";

/** @returns One chip per theme, the current one chosen. */
export const ThemeControl = () => {
  const dispatch = useAppDispatch();
  const strings = useStrings(resolveSettingsStrings).display;
  const { theme, setTheme } = useTheme();
  return (
    <Radios
      options={Object.fromEntries(
        THEME_NAMES.map((name) => [name, { label: strings.themes[name] }]),
      )}
      value={theme}
      onChange={(name) => {
        if (!name) return;
        setTheme(name);
        dispatch(
          statusActions.POST({
            source: "settings",
            key: "settingSaved",
            tone: "ok",
          }),
        );
      }}
    />
  );
};

/** The pane family the report theme row sets. */
const REPORT_PANE = "report";
/** The report theme row's choice that clears the pane's own mode. */
const FOLLOW = "follow";

/** @returns The report's theme chips: same as the app (chosen while unset), light or dark. */
export const ReportThemeControl = () => {
  const dispatch = useAppDispatch();
  const strings = useStrings(resolveSettingsStrings).display;
  const paneThemes = useAppSelector(selectPaneThemes);
  return (
    <Radios
      options={Object.fromEntries([
        [FOLLOW, { label: strings.reportThemes[FOLLOW] }],
        ...THEME_MODES.map((mode) => [
          mode,
          { label: strings.reportThemes[mode] },
        ]),
      ])}
      value={paneThemes[REPORT_PANE] ?? FOLLOW}
      onChange={(choice) => {
        if (!choice) return;
        dispatch(
          setPaneTheme(
            paneThemes,
            REPORT_PANE,
            choice === FOLLOW
              ? null
              : (THEME_MODES.find((mode) => mode === choice) ?? null),
          ),
        );
      }}
    />
  );
};
