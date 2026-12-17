/**
 * The report's bottom bar: on the left three bare icons — Generate conclusion, Review with AI,
 * Download PDF; on the right the sign
 * state — the violet Sign (the count of open checks lives in the strip above), the white "Reopen · m:ss" (the
 * one place the hold's countdown shows) while the hold runs, and "Signed" with the green "Sent to the clinic" once it
 * ended; "Signed — waiting for connection" with "Reopen" (it withdraws the sign) while a sign waits
 * in the outbound journal. The countdown ticks on the client from the server's `holdUntil`; when it
 * runs out the report looks signed at once (the server treats it so). Every button's name, chord or
 * the reason it cannot run shows in the app's hover hint, never as the browser's native tooltip.
 */
import { LuCheck } from "react-icons/lu";
import Button from "@/components/button";
import { useHoverHint } from "@/components/hoverHint";
import { CommandButton } from "@/modules/command/commandButton";
import { useCommand } from "@/modules/command/useCommand";
import { formatUiString, useStrings } from "@/modules/i18n";
import styles from "@/modules/report/components/footer/index.module.scss";
import {
  formatHoldLeft,
  holdStateOf,
  selectReport,
} from "@/modules/report/selectors";
import { resolveReportStrings } from "@/modules/report/strings";
import { useNow } from "@/modules/worklist/useNow";
import { useAppSelector } from "@/store/hooks";
import { REPORT_CONFIG } from "@/modules/report/config";

/** The helpers on the left, in order. */
export const FOOTER_HELPERS: readonly string[] = REPORT_CONFIG.footerHelpers;

/** @returns The bottom bar. */
export const ReportFooter = () => {
  const strings = useStrings(resolveReportStrings);
  const report = useAppSelector(selectReport);
  const now = useNow(report.data.caseStatus === "on_hold");
  const hold = holdStateOf(report.data.caseStatus, report.data.holdUntil, now);
  const sign = useCommand("report.sign");
  const reopen = useCommand("report.reopen");
  const signHint = useHoverHint(sign.hint);
  const reopenHint = useHoverHint(reopen.hint);
  return (
    <footer className={styles.footer}>
      <div className={styles.helpers}>
        {FOOTER_HELPERS.map((id) => (
          <CommandButton key={id} id={id} />
        ))}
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
              {...reopenHint}
              data-command={"report.reopen"}
              onClick={() => reopen.invoke("pointer")}
            >
              {strings.footer.withdraw}
            </Button>
          </>
        ) : hold.kind === "draft" ? (
          <>
            <Button
              variant={"primary"}
              size={"small"}
              Icon={sign.icon}
              state={report.requests.sign === "pending" ? "loading" : null}
              disabled={sign.blocked !== null}
              {...signHint}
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
              {...reopenHint}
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

export default ReportFooter;
