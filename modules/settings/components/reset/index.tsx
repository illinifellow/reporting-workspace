/**
 * @file The control of a settings reset row: a Reset button that spins while the reset runs, then
 * says "Done" or, on failure, comes back in the error colour and runs it again (the failure and the
 * retry said in its title and accessible name), every state about the button's own width, for `resetSettledMs` of the settings config
 * before the button comes back. All states share one cell sized to the widest, so the row never
 * moves; the states not shown are hidden from assistive technology too. A row with `confirm` asks its question first (`<confirm>Title`, `Lead`, `Warning`,
 * `Confirm`, `Cancel` of the section's copy).
 */
import { useState } from "react";
import { LuCheck } from "react-icons/lu";
import Button, { COMPACT } from "@/components/button";
import Confirm from "@/components/confirm";
import { useStrings } from "@/modules/i18n";
import {
  resetKeyOf,
  settingsActions,
  type ResetRequest,
} from "@/modules/settings/reducer";
import { resolveSettingsStrings } from "@/modules/settings/strings";
import styles from "@/modules/settings/components/reset/index.module.scss";
import { useAppDispatch, useAppSelector } from "@/store/hooks";

/** Props of {@link ResetControl}. */
export interface ResetControlProps {
  /** What the reset puts back. */
  request: ResetRequest;
  /** The row's label, for the button's accessible name. */
  label: string;
  /** Id of the row's description. */
  describedById?: string;
  /** Why the reset cannot run now (role, nothing to reset, inert section); absent: it can. */
  blockedReason?: string;
  /** The section's copy, for the question. */
  copy: Record<string, unknown>;
  /** Key prefix of the question asked first; absent: none. */
  confirm?: string;
}

/**
 * @param props - {@link ResetControlProps}.
 * @returns The control.
 */
export const ResetControl = ({
  request,
  label,
  describedById,
  blockedReason,
  copy,
  confirm,
}: ResetControlProps) => {
  const dispatch = useAppDispatch();
  const strings = useStrings(resolveSettingsStrings).resets;
  const state =
    useAppSelector(
      (root) => root.settings.requests.resets[resetKeyOf(request)],
    ) ?? "idle";
  const [asking, setAsking] = useState(false);
  const run = () => dispatch(settingsActions.RESET(request));
  const text = (key: string) => String(copy[`${confirm}${key}`] ?? "");
  const shown = state === "pending" ? "idle" : state;
  return (
    <span className={styles.reset} data-state={shown}>
      <span
        className={styles.cell}
        data-cell={"idle"}
        aria-hidden={shown !== "idle" || undefined}
      >
        <Button
          variant={"secondary"}
          size={COMPACT}
          state={state === "pending" ? "loading" : null}
          disabled={Boolean(blockedReason)}
          title={blockedReason}
          aria-label={`${strings.reset} ${label}`}
          aria-describedby={describedById}
          onClick={() => (confirm ? setAsking(true) : run())}
        >
          {state === "pending" ? strings.resetting : strings.reset}
        </Button>
      </span>
      <span
        className={styles.cell}
        data-cell={"success"}
        role={"status"}
        aria-hidden={shown !== "success" || undefined}
      >
        <LuCheck className={styles.check} aria-hidden={"true"} />
        {strings.done}
      </span>
      <span
        className={styles.cell}
        data-cell={"failure"}
        role={"alert"}
        aria-hidden={shown !== "failure" || undefined}
      >
        <Button
          variant={"secondary"}
          size={COMPACT}
          className={styles.failed}
          title={`${strings.failed} ${strings.retry}`}
          aria-label={`${strings.failed} ${strings.retry}: ${label}`}
          onClick={run}
        >
          {strings.reset}
        </Button>
      </span>
      {confirm ? (
        <Confirm
          open={asking}
          onCancel={() => setAsking(false)}
          onConfirm={() => {
            setAsking(false);
            run();
          }}
          busy={false}
          title={text("Title")}
          lead={text("Lead")}
          warning={text("Warning")}
          cancelLabel={text("Cancel")}
          confirmLabel={text("Confirm")}
        />
      ) : null}
    </span>
  );
};

export default ResetControl;
