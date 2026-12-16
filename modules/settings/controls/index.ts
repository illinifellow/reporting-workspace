/**
 * The named controls settings rows draw, by the name `config.yaml` gives them.
 */
import type { ComponentType } from "react";
import type { ControlName } from "@/modules/settings/config";
import { DemoResetControl } from "@/modules/settings/controls/data";
import { ThemeControl } from "@/modules/settings/controls/display";
import {
  IdentityControl,
  ProfileHandleControl,
  ProfileNameControl,
  ProfileRoleControl,
  SignOutControl,
} from "@/modules/settings/controls/profile";
import type { SettingsControlProps } from "@/modules/settings/controls/types";
import {
  PriorLayoutControl,
  SeriesOrderControl,
  TargetLayoutControl,
} from "@/modules/settings/controls/viewer";
import {
  MicrophoneControl,
  MicTestControl,
  PushToTalkControl,
  SpeechPauseControl,
  VoiceModeControl,
  VoiceProviderControl,
} from "@/modules/settings/controls/voice";
import { ShortcutsSection } from "@/modules/shortcuts/views";
import { ColumnChooser } from "@/modules/worklist/components/columnChooser";

/** Every named control. */
export const SETTINGS_CONTROLS: Readonly<
  Record<ControlName, ComponentType<SettingsControlProps>>
> = {
  identity: IdentityControl,
  profileName: ProfileNameControl,
  profileHandle: ProfileHandleControl,
  profileRole: ProfileRoleControl,
  signOut: SignOutControl,
  theme: ThemeControl,
  targetLayout: TargetLayoutControl,
  priorLayout: PriorLayoutControl,
  seriesOrder: SeriesOrderControl,
  shortcuts: ShortcutsSection,
  microphone: MicrophoneControl,
  micTest: MicTestControl,
  voiceMode: VoiceModeControl,
  pushToTalk: PushToTalkControl,
  speechPause: SpeechPauseControl,
  voiceProvider: VoiceProviderControl,
  demoReset: DemoResetControl,
  worklistColumns: ColumnChooser,
};
