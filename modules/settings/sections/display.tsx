/**
 * Display: theme (Graphite or Milk), text size, bionic reading.
 */
import SegmentTabs from "@/components/segmentTabs";
import { SettingRow } from "@/components/settingRow";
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
      <SettingRow label={strings.theme} description={strings.themeDescription}>
        {() => (
          <SegmentTabs
            segments={THEME_NAMES.map((name) => ({
              key: name,
              label: strings.themes[name],
              accent: "neutral",
              count: null,
            }))}
            activeKeys={[theme]}
            onSelect={(name) => {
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
      </SettingRow>
      <SettingRow
        label={strings.textSize}
        description={strings.textSizeDescription}
      >
        {() => (
          <SegmentTabs
            segments={(
              Object.keys(SETTINGS_CONFIG.textSizes) as (typeof textSize)[]
            ).map((size) => ({
              key: size,
              label: strings.textSizes[size],
              accent: "neutral",
              count: null,
            }))}
            activeKeys={[textSize]}
            onSelect={(size) => setTextSize(size as typeof textSize)}
          />
        )}
      </SettingRow>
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
