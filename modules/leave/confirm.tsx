/**
 * @file leave/confirm — asks before the app itself switches or closes a case the reader left work
 * on: a case waiting for his Sign, or typed text still on its way to the server.
 *
 * `requestLeave` (`modules/leave/hold`) holds the move and this dialog asks; Leave lets the move run, Stay drops it. A Leave
 * taken on a case that waits for the reader's Sign is logged, so a case left waiting is on record.
 * Mounted once per window, beside the unload guard.
 */
import { useSyncExternalStore } from "react";
import { shallowEqual } from "react-redux";
import Confirm from "@/components/confirm";
import { defineStrings, formatUiString, useStrings } from "@/modules/i18n";
import {
  isLeaveHeld,
  settleLeave,
  subscribeLeaveHold,
} from "@/modules/leave/hold";
import { readAbandonedWork } from "@/modules/leave/work";
import rawStrings from "@/modules/leave/strings.yaml";
import { logger } from "@/modules/logger";
import { useAppSelector } from "@/store/hooks";

/** One question's words. */
interface LeaveQuestion {
  title: string;
  lead: string;
  stay: string;
  go: string;
}

/** Strings of the leave question, one block per stage. */
interface LeaveStrings {
  signTitle: string;
  signLead: string;
  signStay: string;
  signGo: string;
  taskTitle: string;
  taskLead: string;
  taskStay: string;
  taskGo: string;
}

const resolveLeaveStrings = defineStrings<LeaveStrings>(
  rawStrings,
  "modules/leave/strings.yaml",
);

/**
 * The dialog. Renders nothing while no move is held.
 *
 * @returns The question.
 */
export const LeaveConfirm = () => {
  const held = useSyncExternalStore(
    subscribeLeaveHold,
    isLeaveHeld,
    () => false,
  );
  const work = useAppSelector(readAbandonedWork, shallowEqual);
  const strings = useStrings(resolveLeaveStrings);
  const prefix = work?.stage ?? "task";
  const question: LeaveQuestion = {
    title: strings[`${prefix}Title`],
    lead: strings[`${prefix}Lead`],
    stay: strings[`${prefix}Stay`],
    go: strings[`${prefix}Go`],
  };
  return (
    <Confirm
      open={held}
      onCancel={() => settleLeave(false)}
      onConfirm={() => {
        if (work?.stage === "sign")
          logger.warn("leave: a case was left waiting for Sign", {
            caseId: work.caseId,
          });
        settleLeave(true);
      }}
      title={question.title}
      lead={formatUiString(question.lead, { case: work?.accession ?? "" })}
      cancelLabel={question.stay}
      confirmLabel={question.go}
    />
  );
};

export default LeaveConfirm;
