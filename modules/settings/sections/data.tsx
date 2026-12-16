/**
 * Data: what this computer keeps, each with its own Reset (worklist view, layout, detached
 * panes, all shortcuts), and "Reset demo data", disabled until the demo reset arrives.
 */
import Button from "@/components/button";
import { SettingRow } from "@/components/settingRow";
import { useStrings } from "@/modules/i18n";
import { settingsActions, type LocalReset } from "@/modules/settings/reducer";
import { resolveSettingsStrings } from "@/modules/settings/strings";
import { selectPoppedPanes } from "@/modules/workstation/selectors";
import styles from "@/modules/settings/index.module.scss";
import { useAppDispatch, useAppSelector } from "@/store/hooks";

/** Local resets in the order the section lists them. */
const LOCAL_RESETS: readonly LocalReset[] = [
  "worklistView",
  "layout",
  "popped",
  "shortcuts",
];

/** @returns The Data section. */
export const DataSection = () => {
  const dispatch = useAppDispatch();
  const strings = useStrings(resolveSettingsStrings).data;
  const popped = useAppSelector(selectPoppedPanes);
  return (
    <>
      <h3 className={styles.subheading}>{strings.heading}</h3>
      {LOCAL_RESETS.map((what) => {
        const blocked = what === "popped" && popped.length === 0;
        return (
          <SettingRow
            key={what}
            label={strings[what]}
            description={strings[`${what}Description`]}
          >
            {() => (
              <Button
                variant={"secondary"}
                size={"small"}
                disabled={blocked}
                title={blocked ? strings.poppedNone : undefined}
                onClick={() => dispatch(settingsActions.RESET_LOCAL(what))}
              >
                {strings.reset}
              </Button>
            )}
          </SettingRow>
        );
      })}
      <h3 className={styles.subheading}>{strings.demoHeading}</h3>
      <SettingRow label={strings.demo} description={strings.demoDescription}>
        {() => (
          <Button
            variant={"danger"}
            size={"small"}
            disabled
            title={strings.demoLater}
          >
            {strings.demo}
          </Button>
        )}
      </SettingRow>
    </>
  );
};

export default DataSection;
