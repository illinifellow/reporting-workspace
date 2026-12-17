/**
 * The report's bottom bar: on the left three bare icons — Generate conclusion, Review with AI,
 * Download PDF (name and chord in the hover hint from the command registry); on the right the sign
 * state — the violet Sign (with the count of open checks beside it), the white "Reopen · m:ss" (the
 * one place the hold's countdown shows) while the hold runs, and "Signed" with the green "Sent to the clinic" once it
 * ended; "Signed — waiting for connection" with "Reopen" (it withdraws the sign) while a sign waits
 * in the outbound journal. The countdown ticks on the client from the server's `holdUntil`; when it
 * runs out the report looks signed at once (the server treats it so).
 */
import { LuCheck, LuTriangleAlert } from "react-icons/lu";
import Button from "@/components/button";
import type { AutoCheckState } from "@/modules/assist/reducer";
import { CommandButton } from "@/modules/command/commandButton";
import { useCommand } from "@/modules/command/useCommand";
import { formatUiString, useStrings } from "@/modules/i18n";
import { selectOpenLateralityIssues } from "@/modules/laterality/selectors";
import styles from "@/modules/report/components/footer/index.module.scss";
import { reportActions } from "@/modules/report/reducer";
import {
  formatHoldLeft,
  holdStateOf,
  selectReport,
  selectValidation,
} from "@/modules/report/selectors";
import { resolveReportStrings } from "@/modules/report/strings";
import { useNow } from "@/modules/worklist/useNow";
import { useAppDispatch, useAppSelector } from "@/store/hooks";
import { REPORT_CONFIG } from "@/modules/report/config";

/** The helpers on the left, in order. */
export const FOOTER_HELPERS: readonly string[] = REPORT_CONFIG.footerHelpers;

/** @returns The bottom bar. */
export const ReportFooter = () => {
  const dispatch = useAppDispatch();
  const strings = useStrings(resolveReportStrings);
  const report = useAppSelector(selectReport);
  const validation = useAppSelector(selectValidation);
  const laterality = useAppSelector(selectOpenLateralityIssues);
  const suggestions = useAppSelector((state) => state.assist.data.suggestions);
  const auto = useAppSelector((state) => state.assist.ui.auto);
  const now = useNow(report.data.caseStatus === "on_hold");
  const hold = holdStateOf(report.data.caseStatus, report.data.holdUntil, now);
  const sign = useCommand("report.sign");
  const reopen = useCommand("report.reopen");
  const openChecks =
    validation.errors.length +
    validation.warnings.length +
    laterality.length +
    suggestions.length;
  return (
    <footer className={styles.footer}>
      <div className={styles.helpers}>
        {FOOTER_HELPERS.map((id) => (
          <CommandButton key={id} id={id} />
        ))}
        {auto.status !== "idle" ? (
          <span
            className={styles.auto}
            role={"status"}
            data-status={auto.status}
          >
            {autoCheckText(auto, strings.footer)}
          </span>
        ) : null}
      </div>
      <div
        className={styles.sign}
        data-hold={report.data.signQueued ? "queued" : hold.kind}
      >
        {report.data.signQueued ? (
          <>
            <span className={styles.label}>{strings.footer.signQueued}</span>
            <Button
              variant={"secondary"}
              size={"small"}
              Icon={reopen.icon}
              className={styles.reopen}
              disabled={reopen.blocked !== null}
              title={reopen.hint}
              data-command={"report.reopen"}
              onClick={() => reopen.invoke("pointer")}
            >
              {strings.footer.withdraw}
            </Button>
          </>
        ) : hold.kind === "draft" ? (
          <>
            {openChecks ? (
              <Button
                variant={"ghost"}
                size={"small"}
                Icon={LuTriangleAlert}
                className={styles.checks}
                data-blocking={validation.errors.length > 0}
                onClick={() => dispatch(reportActions.SET_PANEL("checks"))}
              >
                {formatUiString(strings.footer.openChecks, {
                  count: openChecks,
                })}
              </Button>
            ) : null}
            <Button
              variant={"primary"}
              size={"small"}
              Icon={sign.icon}
              state={report.requests.sign === "pending" ? "loading" : null}
              disabled={sign.blocked !== null}
              title={sign.hint}
              data-command={"report.sign"}
              onClick={() => sign.invoke("pointer")}
            >
              {strings.footer.sign}
            </Button>
          </>
        ) : hold.kind === "hold" ? (
          <>
            <Button
              variant={"secondary"}
              size={"small"}
              Icon={reopen.icon}
              className={styles.reopen}
              state={report.requests.reopen === "pending" ? "loading" : null}
              disabled={reopen.blocked !== null}
              title={reopen.hint}
              data-command={"report.reopen"}
              onClick={() => reopen.invoke("pointer")}
            >
              {formatUiString(strings.footer.reopen, {
                left: formatHoldLeft(hold.leftMs),
              })}
            </Button>
          </>
        ) : (
          <>
            <span className={styles.label}>{strings.footer.signed}</span>
            <span className={styles.sent} data-testid={"sent-to-clinic"}>
              <LuCheck aria-hidden={"true"} />
              {strings.footer.sentToClinic}
            </span>
          </>
        )}
      </div>
    </footer>
  );
};

/**
 * Words of the automatic review's status.
 *
 * @param auto - The automatic review's state (not `idle`).
 * @param copy - Footer copy.
 * @returns "Checking…", "Checked 14:05 · 2 to review", "No issues · 14:05" or the calm failure line.
 */
const autoCheckText = (
  auto: AutoCheckState,
  copy: Record<string, string>,
): string => {
  if (auto.status === "running") return copy.autoChecking;
  const time = auto.at
    ? new Date(auto.at).toLocaleTimeString([], {
        hour: "2-digit",
        minute: "2-digit",
      })
    : "";
  if (auto.status === "failed")
    return formatUiString(copy.autoFailed, { time });
  return auto.count
    ? formatUiString(copy.autoFound, { time, count: auto.count })
    : formatUiString(copy.autoClean, { time });
};

export default ReportFooter;
