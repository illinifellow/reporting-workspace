/**
 * Display controls: the theme chips (Graphite or Milk), which save through the theme module
 * rather than a preference and say so in the status bar.
 */
import FilterChips from "@/components/filterchips";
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
    <FilterChips
      chips={THEME_NAMES.map((name) => ({
        key: name,
        text: strings.themes[name],
        tone: "neutral",
        count: null,
      }))}
      selectedKeys={[theme]}
      onPick={(name) => {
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
