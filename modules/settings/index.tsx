/**
 * The settings screen: full screen in place of the dock, like an editor's preferences. The
 * section list on the left (its own tile), the open section on the right, with the section's
 * name and a way back to the workspace. Sections follow `config.yaml` → `sections`.
 */
import classnames from "classnames";
import type { ComponentType } from "react";
import { CommandButton } from "@/modules/command/commandButton";
import { useStrings } from "@/modules/i18n";
import { SECTION_ICONS } from "@/modules/settings/commands";
import {
  SETTINGS_CONFIG,
  type SettingsSection,
} from "@/modules/settings/config";
import { settingsActions } from "@/modules/settings/reducer";
import { DataSection } from "@/modules/settings/sections/data";
import { DisplaySection } from "@/modules/settings/sections/display";
import { ProfileSection } from "@/modules/settings/sections/profile";
import { ViewerSection } from "@/modules/settings/sections/viewer";
import { VoiceSection } from "@/modules/settings/sections/voice";
import { WorkflowSection } from "@/modules/settings/sections/workflow";
import { selectSettingsSection } from "@/modules/settings/selectors";
import { resolveSettingsStrings } from "@/modules/settings/strings";
import { ShortcutsSection } from "@/modules/shortcuts/views";
import styles from "@/modules/settings/index.module.scss";
import { useAppDispatch, useAppSelector } from "@/store/hooks";
import Scroller from "@/components/scroller";

/** The body of each section. */
const SECTIONS: Readonly<Record<SettingsSection, ComponentType>> = {
  profile: ProfileSection,
  display: DisplaySection,
  workflow: WorkflowSection,
  viewer: ViewerSection,
  shortcuts: ShortcutsSection,
  voice: VoiceSection,
  data: DataSection,
};

/** @returns The settings screen. */
export const SettingsScreen = () => {
  const dispatch = useAppDispatch();
  const strings = useStrings(resolveSettingsStrings);
  const section = useAppSelector(selectSettingsSection);
  const Section = SECTIONS[section];
  return (
    <div className={styles.screen} data-surface={"settings"}>
      <nav className={styles.sidebar} aria-label={strings.sectionsLabel}>
        <p className={styles.sidebarTitle}>{strings.title}</p>
        {SETTINGS_CONFIG.sections.map((id) => {
          const Icon = SECTION_ICONS[id];
          return (
            <button
              key={id}
              type={"button"}
              className={classnames(styles.sidebarItem, {
                [styles._current]: id === section,
              })}
              aria-current={id === section}
              onClick={() => dispatch(settingsActions.OPEN_SECTION(id))}
            >
              <Icon className={styles.sidebarIcon} aria-hidden={"true"} />
              <span className={"truncate"}>{strings.sections[id]}</span>
            </button>
          );
        })}
      </nav>
      <section className={styles.pane} aria-labelledby={"settingsSectionTitle"}>
        <header className={styles.header}>
          <h1 id={"settingsSectionTitle"} className={styles.title}>
            {strings.sections[section]}
          </h1>
          <CommandButton id={"settings.close"} />
        </header>
        <Scroller className={styles.body} key={section} casts>
          <Section />
        </Scroller>
      </section>
    </div>
  );
};

export default SettingsScreen;
