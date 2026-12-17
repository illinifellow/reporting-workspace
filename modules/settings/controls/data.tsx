/**
 * Data controls: "Reset demo data", which asks first; its row's `guard: demo.reset` keeps it inert,
 * with the reason, for a role the access rules do not allow. The
 * resets of what this computer keeps are reset rows (`modules/settings/components/reset`).
 */
import { useState } from "react";
import Button from "@/components/button";
import Confirm from "@/components/confirm";
import { useStrings } from "@/modules/i18n";
import type { SettingsControlProps } from "@/modules/settings/controls/types";
import { settingsActions } from "@/modules/settings/reducer";
import { resolveSettingsStrings } from "@/modules/settings/strings";
import { useAppDispatch, useAppSelector } from "@/store/hooks";

/**
 * @param props.disabledReason - Why it cannot run (the row's guard, or an inert section).
 * @returns "Reset demo data" and the question it asks first.
 */
export const DemoResetControl = ({ disabledReason }: SettingsControlProps) => {
  const dispatch = useAppDispatch();
  const strings = useStrings(resolveSettingsStrings).data;
  const resettingDemo = useAppSelector(
    (state) => state.settings.requests.resetDemo === "pending",
  );
  const [askingDemo, setAskingDemo] = useState(false);
  return (
    <>
      <Button
        variant={"danger"}
        size={"small"}
        disabled={Boolean(disabledReason)}
        data-hint={disabledReason}
        state={resettingDemo ? "loading" : null}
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
