/**
 * Data: what this computer keeps, each with its own Reset (worklist view, layout, detached
 * panes, all shortcuts), and "Reset demo data", which asks first and is open to an admin session
 * only (disabled, with the reason, for any other role).
 */
import { useState } from "react";
import Button from "@/components/button";
import Confirm from "@/components/confirm";
import { SettingRow } from "@/components/settingRow";
import { useStrings } from "@/modules/i18n";
import { settingsActions, type LocalReset } from "@/modules/settings/reducer";
import { resolveSettingsStrings } from "@/modules/settings/strings";
import { selectHasCapability } from "@/modules/user/selectors";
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
  const mayResetDemo = useAppSelector(selectHasCapability("demo.reset"));
  const resettingDemo = useAppSelector(
    (state) => state.settings.requests.resetDemo === "pending",
  );
  const [askingDemo, setAskingDemo] = useState(false);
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
            disabled={!mayResetDemo}
            title={mayResetDemo ? undefined : strings.demoNotAllowed}
            onClick={() => setAskingDemo(true)}
          >
            {strings.demo}
          </Button>
        )}
      </SettingRow>
      <Confirm
        open={askingDemo}
        onCancel={() => setAskingDemo(false)}
        onConfirm={() => dispatch(settingsActions.RESET_DEMO())}
        busy={resettingDemo}
        title={strings.demoConfirmTitle}
        lead={strings.demoConfirmLead}
        warning={strings.demoConfirmWarning}
        cancelLabel={strings.demoCancel}
        confirmLabel={strings.demoConfirm}
      />
    </>
  );
};

export default DataSection;
