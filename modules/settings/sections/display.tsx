/**
 * Display: theme (Graphite or Milk), text size, bionic reading.
 */
import FilterChips from "@/components/filterchips";
import { FieldLine } from "@/components/fieldline";
import { useStrings } from "@/modules/i18n";
import { SETTINGS_CONFIG } from "@/modules/settings/config";
import { ToggleRow } from "@/modules/settings/sections/toggleRow";
import { resolveSettingsStrings } from "@/modules/settings/strings";
import { usePreference } from "@/modules/settings/usePreference";
import { THEME_NAMES, useTheme } from "@/modules/theme";
import { statusActions } from "@/modules/status/reducer";
import { useAppDispatch } from "@/store/hooks";

/** @returns The Display section. */
export const DisplaySection = () => {
  const dispatch = useAppDispatch();
  const strings = useStrings(resolveSettingsStrings).display;
  const { theme, setTheme } = useTheme();
  const [textSize, setTextSize] = usePreference("display", "textSize");
  return (
    <>
      <FieldLine name={strings.theme} explanation={strings.themeDescription}>
        {() => (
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
        )}
      </FieldLine>
      <FieldLine
        name={strings.textSize}
        explanation={strings.textSizeDescription}
      >
        {() => (
          <FilterChips
            chips={(
              Object.keys(SETTINGS_CONFIG.textSizes) as (typeof textSize)[]
            ).map((size) => ({
              key: size,
              text: strings.textSizes[size],
              tone: "neutral",
              count: null,
            }))}
            selectedKeys={[textSize]}
            onPick={(size) => setTextSize(size as typeof textSize)}
          />
        )}
      </FieldLine>
      <ToggleRow
        section={"display"}
        field={"bionicReading"}
        label={strings.bionic}
        description={strings.bionicDescription}
      />
    </>
  );
};

export default DisplaySection;
