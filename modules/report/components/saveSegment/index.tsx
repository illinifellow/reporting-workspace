/**
 * The report-save segment of the status bar: present while a case is open, whatever pane has the
 * focus — "Prefilled draft", "Report saved at 14:32", "Saving report…", "Offline — 3 changes
 * waiting" (the outbound journal's count), "Report not saved", "Report changed in another window",
 * "Signed — waiting for connection" (a sign in the journal), "On hold · 9:41" (ticking from the
 * server's `holdUntil`), "Signed".
 */
import { formatUiString, useStrings } from "@/modules/i18n";
import { selectOutboxCounts } from "@/modules/outbox";
import {
  formatHoldLeft,
  holdStateOf,
  selectReport,
} from "@/modules/report/selectors";
import { resolveReportStrings } from "@/modules/report/strings";
import { useNow } from "@/modules/worklist/useNow";
import { useAppSelector } from "@/store/hooks";

/**
 * Formats a clock time.
 *
 * @param at - Milliseconds since the epoch.
 * @returns "14:32" in the reader's time zone.
 */
const clock = (at: number): string =>
  new Date(at).toLocaleTimeString([], {
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  });

/** @returns The segment's text and tone. */
export const useReportSaveSegment = (): {
  text: string;
  tone: "default" | "ok" | "warn" | "error" | "busy";
} => {
  const strings = useStrings(resolveReportStrings);
  const report = useAppSelector(selectReport);
  const { save } = report.ui;
  const journal = useAppSelector(selectOutboxCounts);
  const { caseStatus, savedAt } = report.data;
  const now = useNow(caseStatus === "on_hold");
  if (report.requests.load !== "success")
    return { text: strings.segment.loading, tone: "busy" };
  const hold = holdStateOf(caseStatus, report.data.holdUntil, now);
  if (hold.kind === "hold")
    return {
      text: formatUiString(strings.segment.onHold, {
        left: formatHoldLeft(hold.leftMs),
      }),
      tone: "default",
    };
  if (hold.kind === "signed")
    return { text: strings.segment.signed, tone: "ok" };
  if (report.data.signQueued)
    return { text: strings.segment.signQueued, tone: "warn" };
  switch (save) {
    case "prefilled":
      return { text: strings.segment.prefilled, tone: "default" };
    case "saved":
      return {
        text: savedAt
          ? formatUiString(strings.segment.saved, { time: clock(savedAt) })
          : strings.segment.savedNow,
        tone: "ok",
      };
    case "pending":
    case "saving":
      return { text: strings.segment.saving, tone: "busy" };
    case "offline":
      return {
        text: journal.total
          ? formatUiString(strings.segment.offlineWaiting, {
              count: journal.total,
            })
          : strings.segment.offline,
        tone: "warn",
      };
    case "conflict":
      return { text: strings.segment.conflict, tone: "error" };
    case "failed":
      return { text: strings.segment.failed, tone: "error" };
    default:
      return { text: strings.segment.loading, tone: "busy" };
  }
};
