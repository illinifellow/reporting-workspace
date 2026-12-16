/**
 * Voice: the rows voice will have — microphone, default mode, push-to-talk key, end-of-speech
 * pause, the AI provider — each present and disabled with the reason, until voice arrives.
 */
import { KeyCaps } from "@/components/keycaps";
import FilterChips from "@/components/filterchips";
import { Select } from "@/components/select";
import { FieldLine } from "@/components/fieldline";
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
      <FieldLine
        name={strings.microphone}
        explanation={strings.microphoneDescription}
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
      </FieldLine>
      <FieldLine name={strings.mode} explanation={strings.modeDescription}>
        {() => (
          <FilterChips
            chips={["command", "dictation"].map((mode) => ({
              key: mode,
              text: strings.modes[mode],
              tone: "neutral",
              count: null,
              disabled: true,
              hint: strings.later,
            }))}
            selectedKeys={["command"]}
            onPick={() => undefined}
          />
        )}
      </FieldLine>
      <FieldLine
        name={strings.pushToTalk}
        explanation={strings.pushToTalkDescription}
      >
        {() => <KeyCaps keys={[SHORTCUTS_CONFIG.leader.label]} />}
      </FieldLine>
      <FieldLine name={strings.pause} explanation={strings.pauseDescription}>
        {() => <span className={`${styles.readout} mono`}>1.2 s</span>}
      </FieldLine>
      <FieldLine
        name={strings.provider}
        explanation={strings.providerDescription}
      >
        {() => <span className={styles.readout}>{strings.notConnected}</span>}
      </FieldLine>
    </div>
  );
};

export default VoiceSection;
