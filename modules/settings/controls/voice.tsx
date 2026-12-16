/**
 * Voice controls: the microphone (the browser's audio inputs), its test (a live level and a test
 * recording played back), the mode speech starts in, the push-to-talk key, the end-of-speech pause
 * and how speech is recognised.
 */
import { KeyCaps } from "@/components/keycaps";
import FilterChips from "@/components/filterchips";
import { Select } from "@/components/select";
import { formatUiString, ValueText, useStrings } from "@/modules/i18n";
import type { SettingsControlProps } from "@/modules/settings/controls/types";
import { resolveSettingsStrings } from "@/modules/settings/strings";
import { usePreference } from "@/modules/settings/usePreference";
import { SHORTCUTS_CONFIG } from "@/modules/shortcuts/config";
import styles from "@/modules/settings/index.module.scss";
import { MicTest } from "@/modules/voice";
import { useMicrophones } from "@/modules/voice/components/mictest";
import { VOICE_CONFIG, VOICE_MODES } from "@/modules/voice/config";
import { recognitionEngine } from "@/modules/voice/recognition";

/**
 * @param props - The row's label.
 * @returns The microphone picker: the system's default and every audio input.
 */
export const MicrophoneControl = ({ label }: SettingsControlProps) => {
  const strings = useStrings(resolveSettingsStrings).voice;
  const [microphone, setMicrophone] = usePreference("voice", "microphone");
  const devices = useMicrophones();
  return (
    <Select
      value={microphone}
      options={[
        { value: "default", label: strings.systemDefault },
        ...devices.map((device, index) => ({
          value: device.deviceId,
          label:
            device.label ||
            formatUiString(strings.unnamedMicrophone, { number: index + 1 }),
        })),
      ]}
      label={label}
      onChange={setMicrophone}
    />
  );
};

/** @returns The microphone test of the chosen microphone. */
export const MicTestControl = () => {
  const [microphone] = usePreference("voice", "microphone");
  return <MicTest deviceId={microphone} />;
};

/** @returns The mode chips: what speech becomes when listening starts. */
export const VoiceModeControl = () => {
  const strings = useStrings(resolveSettingsStrings).voice;
  const [mode, setMode] = usePreference("voice", "mode");
  return (
    <FilterChips
      chips={VOICE_MODES.map((each) => ({
        key: each,
        text: strings.modes[each],
        tone: "neutral",
        count: null,
      }))}
      selectedKeys={[mode]}
      onPick={(picked) => setMode(picked as (typeof VOICE_MODES)[number])}
    />
  );
};

/** @returns The push-to-talk key: the leader key, held. */
export const PushToTalkControl = () => (
  <KeyCaps keys={[SHORTCUTS_CONFIG.leader.label]} />
);

/** @returns The end-of-speech pause, its number in the value face. */
export const SpeechPauseControl = () => {
  const strings = useStrings(resolveSettingsStrings).voice;
  return (
    <span className={styles.readout}>
      <ValueText
        template={strings.pauseValue}
        values={{ seconds: VOICE_CONFIG.endOfSpeech.pauseMs / 1000 }}
      />
    </span>
  );
};

/** @returns How speech is recognised, or that this browser cannot. */
export const VoiceProviderControl = () => {
  const strings = useStrings(resolveSettingsStrings).voice;
  return (
    <span className={styles.readout}>
      {recognitionEngine().isAvailable()
        ? formatUiString(strings.providerValue, {
            language: VOICE_CONFIG.recognition.language,
          })
        : strings.unsupported}
    </span>
  );
};
