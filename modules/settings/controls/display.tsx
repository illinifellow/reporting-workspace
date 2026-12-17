/**
 * Display controls: the report's own theme (same as the app, light or dark), a preference
 * (`display.paneThemes`). The app's theme is switched from the side bar.
 */
import Radios from "@/components/radios";
import { useStrings } from "@/modules/i18n";
import { selectPaneThemes, setPaneTheme } from "@/modules/settings/paneTheme";
import { resolveSettingsStrings } from "@/modules/settings/strings";
import { THEME_MODES } from "@/modules/theme";
import { useAppDispatch, useAppSelector } from "@/store/hooks";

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
