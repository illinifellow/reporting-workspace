/**
 * The report pane: the open case's report in the editor (or a stored version on view from History),
 * the Checks or History panel at its right edge, the strip over the bottom bar, the bottom bar
 * (helpers, Sign, Reopen), the conflict dialog, and the report's toasts (key image removed with
 * Undo, changes kept locally, merged, takeover).
 *
 * The pane only renders; loading, saving and key images are the sagas' work (`sagas/index.ts`).
 */
import { useEffect, useRef } from "react";
import { Toaster, toast } from "sonner";
import { EmptyState } from "@/components/emptyState";
import { Skeleton } from "@/components/skeleton";
import { useStrings } from "@/modules/i18n";
import { ChecksPanel } from "@/modules/report/components/checks";
import { ConflictDialog } from "@/modules/report/components/conflictDialog";
import { ReportEditor } from "@/modules/report/components/editor";
import { ReportFooter } from "@/modules/report/components/footer";
import { HistoryPanel } from "@/modules/report/components/history";
import { ReportStrip } from "@/modules/report/components/strip";
import styles from "@/modules/report/index.module.scss";
import { selectReport } from "@/modules/report/selectors";
import { resolveReportStrings } from "@/modules/report/strings";
import { VersionPreview } from "@/modules/report/components/versionPreview";
import { THEME_CONFIG, useTheme } from "@/modules/theme";
import { PANE_ICONS } from "@/modules/workstation/commands";
import { useAppSelector } from "@/store/hooks";

/** @returns The report pane. */
export const ReportPane = () => {
  const strings = useStrings(resolveReportStrings);
  const report = useAppSelector(selectReport);
  const preview = useAppSelector((state) => state.history.data.preview);
  const { theme } = useTheme();
  const { caseId, loadId } = report.data;
  const { save, notice, panel, lock } = report.ui;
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
  useEffect(() => {
    if (notice && strings.toasts[notice.key])
      toast(strings.toasts[notice.key], { id: `report-${notice.key}` });
  }, [notice, strings]);
  const document = report.data.unsavedDocument ?? report.data.savedDocument;
  const loaded = caseId && document && report.requests.load === "success";
  return (
    <div className={styles.report} data-surface={"report"} data-lock={lock}>
      <div className={styles.body}>
        <div className={styles.main}>
          {report.requests.load === "failure" ? (
            <EmptyState icon={PANE_ICONS.report} title={strings.loadFailed} />
          ) : loaded ? (
            <>
              {preview ? <VersionPreview preview={preview} /> : null}
              {/* The live editor stays mounted (and keeps the lock) while a version is on view. */}
              <div className={styles.live} hidden={Boolean(preview)}>
                <ReportEditor
                  key={`${caseId}:${loadId}`}
                  caseId={caseId}
                  initialDocument={document}
                />
              </div>
            </>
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
        </div>
        {loaded && panel === "checks" ? <ChecksPanel /> : null}
        {loaded && panel === "history" ? <HistoryPanel /> : null}
      </div>
      {loaded ? <ReportFooter /> : null}
      <ConflictDialog />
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
