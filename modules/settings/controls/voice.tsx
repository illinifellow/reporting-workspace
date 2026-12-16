/**
 * Voice controls: the rows voice will have — microphone, default mode, push-to-talk key,
 * end-of-speech pause, the AI provider — each drawn inert with the section's reason until voice
 * arrives.
 */
import { KeyCaps } from "@/components/keycaps";
import FilterChips from "@/components/filterchips";
import { Select } from "@/components/select";
import { ValueText, useStrings } from "@/modules/i18n";
import { SETTINGS_CONFIG } from "@/modules/settings/config";
import type { SettingsControlProps } from "@/modules/settings/controls/types";
import { resolveSettingsStrings } from "@/modules/settings/strings";
import { SHORTCUTS_CONFIG } from "@/modules/shortcuts/config";
import styles from "@/modules/settings/index.module.scss";

/** Voice modes, in the order the chips show them. */
const VOICE_MODES = ["command", "dictation"] as const;

/**
 * @param props - The row's label and the section's reason.
 * @returns The microphone select, inert.
 */
export const MicrophoneControl = ({
  label,
  disabledReason,
}: SettingsControlProps) => {
  const strings = useStrings(resolveSettingsStrings).voice;
  return (
    <Select
      value={"default"}
      options={[{ value: "default", label: strings.systemDefault }]}
      label={label}
      disabled
      title={disabledReason}
      onChange={() => undefined}
    />
  );
};

/**
 * @param props - The section's reason.
 * @returns The mode chips, inert.
 */
export const VoiceModeControl = ({ disabledReason }: SettingsControlProps) => {
  const strings = useStrings(resolveSettingsStrings).voice;
  return (
    <FilterChips
      chips={VOICE_MODES.map((mode) => ({
        key: mode,
        text: strings.modes[mode],
        tone: "neutral",
        count: null,
        disabled: true,
        hint: disabledReason,
      }))}
      selectedKeys={[VOICE_MODES[0]]}
      onPick={() => undefined}
    />
  );
};

/** @returns The push-to-talk key: the leader key. */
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
        values={{ seconds: SETTINGS_CONFIG.speechPauseSeconds }}
      />
    </span>
  );
};

/** @returns The provider's state. */
export const VoiceProviderControl = () => {
  const strings = useStrings(resolveSettingsStrings).voice;
  return <span className={styles.readout}>{strings.notConnected}</span>;
};
