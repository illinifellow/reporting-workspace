/**
 * The report pane: the open case's report in the editor, the strip over its footer, and the toasts
 * of the report (key image removed with Undo, changes kept locally).
 *
 * The pane only renders; loading, saving and key images are the sagas' work (`sagas/index.ts`).
 */
import { useEffect, useRef } from "react";
import { Toaster, toast } from "sonner";
import { EmptyState } from "@/components/emptyState";
import { Skeleton } from "@/components/skeleton";
import { useStrings } from "@/modules/i18n";
import { ReportEditor } from "@/modules/report/components/editor";
import { ReportStrip } from "@/modules/report/components/strip";
import styles from "@/modules/report/index.module.scss";
import { selectReport } from "@/modules/report/selectors";
import { resolveReportStrings } from "@/modules/report/strings";
import { THEME_CONFIG, useTheme } from "@/modules/theme";
import { PANE_ICONS } from "@/modules/workstation/commands";
import { useAppSelector } from "@/store/hooks";

/** @returns The report pane. */
export const ReportPane = () => {
  const strings = useStrings(resolveReportStrings);
  const report = useAppSelector(selectReport);
  const { theme } = useTheme();
  const { caseId } = report.data;
  const { save } = report.ui;
  const wasStuck = useRef(false);
  useEffect(() => {
    // One toast per outage, one when the changes reach the server again.
    const stuck = save === "offline" || save === "failed";
    if (stuck && !wasStuck.current)
      toast(strings.toasts.keptLocally, { id: "report-kept-locally" });
    if (!stuck && wasStuck.current && save === "saved")
      toast(strings.toasts.reachedServer, { id: "report-kept-locally" });
    if (stuck || save === "saved") wasStuck.current = stuck;
  }, [save, strings]);
  const document = report.data.unsavedDocument ?? report.data.savedDocument;
  return (
    <div className={styles.report} data-surface={"report"}>
      {report.requests.load === "failure" ? (
        <EmptyState icon={PANE_ICONS.report} title={strings.loadFailed} />
      ) : caseId && document && report.requests.load === "success" ? (
        <ReportEditor key={caseId} caseId={caseId} initialDocument={document} />
      ) : (
        <div
          className={styles.loading}
          aria-label={strings.loading}
          aria-busy={"true"}
        >
          <Skeleton shape={"bar"} />
          <Skeleton shape={"bar"} />
          <Skeleton shape={"bar"} />
        </div>
      )}
      <ReportStrip />
      <Toaster
        theme={
          THEME_CONFIG.themes.find((entry) => entry.name === theme)?.mode ??
          "dark"
        }
        position={"bottom-center"}
        toastOptions={{ className: styles.toast }}
      />
    </div>
  );
};

export default ReportPane;
