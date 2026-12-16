/**
 * Voice: the rows voice will have — microphone, default mode, push-to-talk key, end-of-speech
 * pause, the AI provider — each present and disabled with the reason, until voice arrives.
 */
import { KeyBadge } from "@/components/keyBadge";
import SegmentTabs from "@/components/segmentTabs";
import { Select } from "@/components/select";
import { SettingRow } from "@/components/settingRow";
import { useStrings } from "@/modules/i18n";
import { SHORTCUTS_CONFIG } from "@/modules/shortcuts/config";
import { resolveSettingsStrings } from "@/modules/settings/strings";
import styles from "@/modules/settings/index.module.scss";

/** @returns The Voice section. */
export const VoiceSection = () => {
  const strings = useStrings(resolveSettingsStrings).voice;
  return (
    <div className={styles.later} title={strings.later}>
      <p className={`${styles.note} wrap`}>{strings.later}</p>
      <SettingRow
        label={strings.microphone}
        description={strings.microphoneDescription}
      >
        {() => (
          <Select
            value={"default"}
            options={[{ value: "default", label: strings.systemDefault }]}
            label={strings.microphone}
            disabled
            title={strings.later}
            onChange={() => undefined}
          />
        )}
      </SettingRow>
      <SettingRow label={strings.mode} description={strings.modeDescription}>
        {() => (
          <SegmentTabs
            segments={["command", "dictation"].map((mode) => ({
              key: mode,
              label: strings.modes[mode],
              accent: "neutral",
              count: null,
              disabled: true,
              hint: strings.later,
            }))}
            activeKeys={["command"]}
            onSelect={() => undefined}
          />
        )}
      </SettingRow>
      <SettingRow
        label={strings.pushToTalk}
        description={strings.pushToTalkDescription}
      >
        {() => <KeyBadge keys={[SHORTCUTS_CONFIG.leader.label]} />}
      </SettingRow>
      <SettingRow label={strings.pause} description={strings.pauseDescription}>
        {() => <span className={`${styles.readout} mono`}>1.2 s</span>}
      </SettingRow>
      <SettingRow
        label={strings.provider}
        description={strings.providerDescription}
      >
        {() => <span className={styles.readout}>{strings.notConnected}</span>}
      </SettingRow>
    </div>
  );
};

export default VoiceSection;
