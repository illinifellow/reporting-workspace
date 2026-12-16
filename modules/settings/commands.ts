/**
 * Commands of the settings screen and the profile: open settings at a section, close them,
 * switch the theme, sign out.
 */
import {
  LuDatabase,
  LuKeyboard,
  LuLogOut,
  LuMic,
  LuMonitor,
  LuScanLine,
  LuSlidersHorizontal,
  LuSunMoon,
  LuUser,
  LuWorkflow,
  LuX,
} from "react-icons/lu";
import type { CommandDescriptor, CommandIcon } from "@/modules/command/types";
import type { SettingsSection } from "@/modules/settings/config";
import { settingsActions } from "@/modules/settings/reducer";
import { userActions } from "@/modules/user/reducer";
import { workstationActions } from "@/modules/workstation/reducer";

/** Icons of the settings sections, shared by the screen's navigation. */
export const SECTION_ICONS: Readonly<Record<SettingsSection, CommandIcon>> = {
  profile: LuUser,
  display: LuMonitor,
  workflow: LuWorkflow,
  viewer: LuScanLine,
  shortcuts: LuKeyboard,
  voice: LuMic,
  data: LuDatabase,
};

const sectionCommand = (section: SettingsSection): CommandDescriptor => ({
  id: `settings.${section}`,
  area: "settings",
  icon: SECTION_ICONS[section],
  run: () => [
    settingsActions.OPEN_SECTION(section),
    workstationActions.OPEN_SCREEN("settings"),
  ],
});

/** The settings and profile commands. */
export const SETTINGS_COMMANDS: readonly CommandDescriptor[] = [
  {
    id: "settings.open",
    guard: "settings.own",
    area: "settings",
    icon: LuSlidersHorizontal,
    run: () => workstationActions.OPEN_SCREEN("settings"),
  },
  ...(Object.keys(SECTION_ICONS) as SettingsSection[]).map(sectionCommand),
  {
    id: "settings.close",
    area: "settings",
    icon: LuX,
    when: (context) => (context.screen === "workspace" ? "alreadyOpen" : null),
    run: () => workstationActions.OPEN_SCREEN("workspace"),
  },
  {
    id: "profile.toggleTheme",
    area: "profile",
    icon: LuSunMoon,
    run: () => settingsActions.TOGGLE_THEME(),
  },
  {
    id: "profile.signOut",
    area: "profile",
    icon: LuLogOut,
    run: () => userActions.DELETE_SESSION(),
  },
];
