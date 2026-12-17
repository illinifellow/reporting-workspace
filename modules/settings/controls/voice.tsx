/**
 * Voice controls: the microphone (the browser's audio inputs), its test (a live level and a test
 * recording played back), the mode speech starts in, the end-of-speech pause and the language
 * speech is recognised in.
 */
import Radios from "@/components/radios";
import { Select } from "@/components/select";
import { formatUiString, useStrings } from "@/modules/i18n";
import type { SettingsControlProps } from "@/modules/settings/controls/types";
import { resolveSettingsStrings } from "@/modules/settings/strings";
import { usePreference } from "@/modules/settings/usePreference";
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
    <Radios
      options={Object.fromEntries(
        VOICE_MODES.map((each) => [each, { label: strings.modes[each] }]),
      )}
      value={mode}
      onChange={(picked) =>
        picked && setMode(picked as (typeof VOICE_MODES)[number])
      }
    />
  );
};

/**
 * @param props - The row's label and description id.
 * @returns The end-of-speech pause picker: the configured pauses, in seconds.
 */
export const SpeechPauseControl = ({
  label,
  describedById,
}: SettingsControlProps) => {
  const strings = useStrings(resolveSettingsStrings).voice;
  const [pauseMs, setPauseMs] = usePreference("voice", "pauseMs");
  return (
    <Select
      value={String(pauseMs)}
      options={VOICE_CONFIG.endOfSpeech.pausesMs.map((each) => ({
        value: String(each),
        label: formatUiString(strings.pauseValue, { seconds: each / 1000 }),
      }))}
      label={label}
      describedById={describedById}
      onChange={(picked) => setPauseMs(Number(picked))}
    />
  );
};

/**
 * @param props - The row's label and description id.
 * @returns The recognition language picker; inert, saying why, where the browser cannot
 *   recognise speech.
 */
export const VoiceLanguageControl = ({
  label,
  describedById,
}: SettingsControlProps) => {
  const strings = useStrings(resolveSettingsStrings).voice;
  const [language, setLanguage] = usePreference("voice", "language");
  const available = recognitionEngine().isAvailable();
  return (
    <Select
      value={language}
      options={VOICE_CONFIG.recognition.languages.map((each) => ({
        value: each,
        label: strings.languages[each] ?? each,
      }))}
      label={label}
      describedById={describedById}
      disabled={!available}
      title={available ? undefined : strings.unsupported}
      onChange={setLanguage}
    />
  );
};
