/**
 * The settings screen: full screen in place of the dock, like an editor's preferences. The
 * section list on the left (its own tile), the open section on the right, with the section's
 * name and a way back to the workspace. Sections, their widths and their rows follow
 * `config.yaml` → `sections`, drawn by the one row renderer (`rows.tsx`).
 */
import classnames from "classnames";
import { CommandButton } from "@/modules/command/commandButton";
import { commandMark, useInvoke } from "@/modules/command/useCommand";
import { useStrings } from "@/modules/i18n";
import { SECTION_ICONS } from "@/modules/settings/commands";
import { SETTINGS_CONFIG } from "@/modules/settings/config";
import { SectionRows } from "@/modules/settings/rows";
import { selectSettingsSection } from "@/modules/settings/selectors";
import { resolveSettingsStrings } from "@/modules/settings/strings";
import styles from "@/modules/settings/index.module.scss";
import { useAppSelector } from "@/store/hooks";
import Scroller from "@/components/scroller";
import { SURFACE_MARK } from "@/components/dismiss";

/** @returns The settings screen. */
export const SettingsScreen = () => {
  const invoke = useInvoke();
  const strings = useStrings(resolveSettingsStrings);
  const section = useAppSelector(selectSettingsSection);
  const open =
    SETTINGS_CONFIG.sections.find(({ id }) => id === section) ??
    SETTINGS_CONFIG.sections[0];
  return (
    <div className={styles.screen} data-surface={"settings"}>
      <nav
        {...SURFACE_MARK}
        className={styles.sidebar}
        aria-label={strings.sectionsLabel}
      >
        <p className={styles.sidebarTitle}>{strings.title}</p>
        {SETTINGS_CONFIG.sections.map(({ id }) => {
          const Icon = SECTION_ICONS[id];
          return (
            <button
              key={id}
              type={"button"}
              className={classnames(styles.sidebarItem, {
                [styles._current]: id === section,
              })}
              aria-current={id === section}
              {...commandMark(`settings.${id}`)}
              onClick={() => invoke(`settings.${id}`)}
            >
              <Icon className={styles.sidebarIcon} aria-hidden={"true"} />
              <span className={"truncate"}>{strings.sections[id]}</span>
            </button>
          );
        })}
      </nav>
      <section
        {...SURFACE_MARK}
        className={styles.pane}
        data-width={open.width}
        aria-labelledby={"settingsSectionTitle"}
      >
        <header className={styles.header}>
          <h1 id={"settingsSectionTitle"} className={styles.title}>
            {strings.sections[open.id]}
          </h1>
          <CommandButton id={"settings.close"} />
        </header>
        <Scroller className={styles.body} key={open.id} casts>
          <SectionRows section={open} />
        </Scroller>
      </section>
    </div>
  );
};

export default SettingsScreen;
