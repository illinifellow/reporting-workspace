/**
 * The named controls settings rows draw, by the name `config.yaml` gives them.
 */
import type { ComponentType } from "react";
import type { ControlName } from "@/modules/settings/config";
import { DemoResetControl } from "@/modules/settings/controls/data";
import {
  ReportThemeControl,
  ThemeControl,
} from "@/modules/settings/controls/display";
import {
  IdentityControl,
  ProfileHandleControl,
  ProfileNameControl,
  ProfileOrganizationControl,
  ProfileRoleControl,
  ProfileTitleControl,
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
  SpeechPauseControl,
  VoiceModeControl,
  VoiceLanguageControl,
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
  profileTitle: ProfileTitleControl,
  profileOrganization: ProfileOrganizationControl,
  profileRole: ProfileRoleControl,
  theme: ThemeControl,
  reportTheme: ReportThemeControl,
  targetLayout: TargetLayoutControl,
  priorLayout: PriorLayoutControl,
  seriesOrder: SeriesOrderControl,
  shortcuts: ShortcutsSection,
  microphone: MicrophoneControl,
  micTest: MicTestControl,
  voiceMode: VoiceModeControl,
  speechPause: SpeechPauseControl,
  voiceLanguage: VoiceLanguageControl,
  demoReset: DemoResetControl,
  worklistColumns: ColumnChooser,
};
