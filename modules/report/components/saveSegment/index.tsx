/**
 * The report-save segment of the status bar: present while a case is open, whatever pane has the
 * focus — "Prefilled draft", "Report saved at 14:32", "Saving report…", "Offline — changes kept on
 * this computer", "Report not saved", "Report changed in another window", "Report signed".
 */
import { formatUiString, useStrings } from "@/modules/i18n";
import { selectReport } from "@/modules/report/selectors";
import { resolveReportStrings } from "@/modules/report/strings";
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
  const { caseStatus, savedAt } = report.data;
  if (report.requests.load !== "success")
    return { text: strings.segment.loading, tone: "busy" };
  if (caseStatus === "on_hold" || caseStatus === "signed")
    return { text: strings.segment.signed, tone: "ok" };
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
      return { text: strings.segment.offline, tone: "warn" };
    case "conflict":
      return { text: strings.segment.conflict, tone: "error" };
    case "failed":
      return { text: strings.segment.failed, tone: "error" };
    default:
      return { text: strings.segment.loading, tone: "busy" };
  }
};
