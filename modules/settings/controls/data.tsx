/**
 * Data controls: the Reset of one kind of data this computer keeps (worklist view, layout,
 * detached panes, shortcuts), and "Reset demo data", which asks first and is open to an admin
 * session only (disabled, with the reason, for any other role).
 */
import { useState } from "react";
import Button from "@/components/button";
import Confirm from "@/components/confirm";
import { selectGuard } from "@/modules/guard";
import { useStrings } from "@/modules/i18n";
import type { SettingsControlProps } from "@/modules/settings/controls/types";
import { settingsActions, type LocalReset } from "@/modules/settings/reducer";
import { resolveSettingsStrings } from "@/modules/settings/strings";
import { selectPoppedPanes } from "@/modules/workstation/selectors";
import { useAppDispatch, useAppSelector } from "@/store/hooks";

/** Local data a reset may clear. */
const LOCAL_RESETS: readonly LocalReset[] = [
  "worklistView",
  "layout",
  "popped",
  "shortcuts",
];

/**
 * @param props.argument - Which local data to clear; one of {@link LOCAL_RESETS}.
 * @returns The Reset button; disabled, with the reason, when there are no detached panes.
 * @throws When the config names unknown local data.
 */
export const LocalResetControl = ({ argument }: SettingsControlProps) => {
  const dispatch = useAppDispatch();
  const strings = useStrings(resolveSettingsStrings).data;
  const popped = useAppSelector(selectPoppedPanes);
  const what = LOCAL_RESETS.find((reset) => reset === argument);
  if (!what)
    throw new Error(
      `settings: localReset expects one of ${LOCAL_RESETS.join(", ")}, received ${argument}`,
    );
  const blocked = what === "popped" && popped.length === 0;
  return (
    <Button
      variant={"secondary"}
      size={"small"}
      disabled={blocked}
      title={blocked ? strings.poppedNone : undefined}
      onClick={() => dispatch(settingsActions.RESET_LOCAL(what))}
    >
      {strings.reset}
    </Button>
  );
};

/** @returns "Reset demo data" and the question it asks first. */
export const DemoResetControl = () => {
  const dispatch = useAppDispatch();
  const strings = useStrings(resolveSettingsStrings).data;
  const mayResetDemo = useAppSelector(selectGuard)("demo.reset");
  const resettingDemo = useAppSelector(
    (state) => state.settings.requests.resetDemo === "pending",
  );
  const [askingDemo, setAskingDemo] = useState(false);
  return (
    <>
      <Button
        variant={"danger"}
        size={"small"}
        disabled={!mayResetDemo}
        title={mayResetDemo ? undefined : strings.demoNotAllowed}
        onClick={() => setAskingDemo(true)}
      >
        {strings.demo}
      </Button>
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
