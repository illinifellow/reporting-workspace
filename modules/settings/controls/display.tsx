/**
 * Display controls: the theme chips (Graphite or Milk), which save through the theme module
 * rather than a preference and say so in the status bar.
 */
import Radios from "@/components/radios";
import { useStrings } from "@/modules/i18n";
import { resolveSettingsStrings } from "@/modules/settings/strings";
import { statusActions } from "@/modules/status/reducer";
import { THEME_NAMES, useTheme } from "@/modules/theme";
import { useAppDispatch } from "@/store/hooks";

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
