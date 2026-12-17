/**
 * The report pane: the open case's report in the editor (or a stored version on view from History),
 * the Checks or History panel at its right edge, the strip over the bottom bar, the bottom bar
 * (helpers, Sign, Reopen), the conflict dialog and the question at the first edit of a past
 * version. It posts the report's notices to the
 * workstation's toast stack (`modules/notices`): changes kept locally until the server has them,
 * merged, takeover.
 *
 * The pane only renders; loading, saving and key images are the sagas' work (`sagas/index.ts`).
 */
import { useEffect, useRef, useState } from "react";
import { usePresence } from "@/components/presence";
import { EmptyState } from "@/components/emptyState";
import { useStrings } from "@/modules/i18n";
import { noticesActions } from "@/modules/notices/reducer";
import { ChecksPanel } from "@/modules/report/components/checks";
import { ConflictDialog } from "@/modules/report/components/conflictDialog";
import { ContinueDialog } from "@/modules/report/components/continueDialog";
import { ReportEditor } from "@/modules/report/components/editor";
import {
  ReportFooterSketch,
  ReportSketch,
} from "@/modules/report/components/sketch";
import { ReportFooter } from "@/modules/report/components/footer";
import { HistoryPanel } from "@/modules/report/components/history";
import { ReportStrip } from "@/modules/report/components/strip";
import styles from "@/modules/report/index.module.scss";
import { selectReport } from "@/modules/report/selectors";
import { resolveReportStrings } from "@/modules/report/strings";
import { VersionPreview } from "@/modules/report/components/versionPreview";
import { PANE_ICONS } from "@/modules/workstation/commands";
import { useAppDispatch, useAppSelector } from "@/store/hooks";

/** Key of the notice that stays while report changes wait on this computer for the server. */
const UNSAVED_NOTICE_KEY = "report.unsaved";

/** @returns The report pane. */
export const ReportPane = () => {
  const dispatch = useAppDispatch();
  const strings = useStrings(resolveReportStrings);
  const report = useAppSelector(selectReport);
  const preview = useAppSelector((state) => state.history.data.preview);
  const { caseId, loadId } = report.data;
  const { save, notice, panel, lock } = report.ui;
  const wasStuck = useRef(false);
  useEffect(() => {
    // One toast while the server fails the save, one when the changes reach it again (an outage
    // has the journal's own notices).
    const stuck = save === "failed";
    // The first stays until the changes reach the server, then gives way to the second.
    if (stuck && !wasStuck.current)
      dispatch(
        noticesActions.SHOW({
          kind: "warning",
          message: strings.toasts.keptLocally,
          key: UNSAVED_NOTICE_KEY,
        }),
      );
    if (!stuck && wasStuck.current && save === "saved") {
      dispatch(noticesActions.SETTLE({ key: UNSAVED_NOTICE_KEY }));
      dispatch(
        noticesActions.SHOW({
          kind: "success",
          message: strings.toasts.reachedServer,
        }),
      );
    }
    if (stuck || save === "saved") wasStuck.current = stuck;
  }, [dispatch, save, strings]);
  useEffect(() => {
    if (notice && strings.toasts[notice.key])
      dispatch(
        noticesActions.SHOW({
          kind: "info",
          message: strings.toasts[notice.key],
        }),
      );
  }, [dispatch, notice, strings]);
  const document = report.data.unsavedDocument ?? report.data.savedDocument;
  const loaded = caseId && document && report.requests.load === "success";
  // The side panel slides in and out: the last one shown stays mounted while it leaves.
  const panelOpen = Boolean(loaded && panel);
  const panelPresence = usePresence<HTMLElement>(panelOpen);
  const [shownPanel, setShownPanel] = useState(panel);
  if (panel && panel !== shownPanel) setShownPanel(panel);
  // The strip's stack height: the text pads its end by it, so its last line scrolls clear.
  const [stackHeight, setStackHeight] = useState(0);
  return (
    <div
      className={styles.report}
      data-surface={"report"}
      data-lock={lock}
      style={
        {
          ...(report.ui.panelSize.x !== null && {
            "--sidePanelDragged": `${report.ui.panelSize.x}px`,
          }),
          ...(report.ui.panelSize.y !== null && {
            "--sidePanelDraggedHeight": `${report.ui.panelSize.y}px`,
          }),
        } as React.CSSProperties
      }
    >
      <div className={styles.body}>
        <div
          className={styles.main}
          style={
            stackHeight
              ? ({
                  "--stripStackRoom": `calc(${stackHeight}px + var(--s2))`,
                } as React.CSSProperties)
              : undefined
          }
        >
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
            <ReportSketch label={strings.loading} />
          )}
          <ReportStrip onHeight={setStackHeight} />
        </div>
        {panelPresence.mounted && shownPanel === "checks" ? (
          <ChecksPanel presence={panelPresence} />
        ) : null}
        {panelPresence.mounted && shownPanel === "history" ? (
          <HistoryPanel presence={panelPresence} />
        ) : null}
      </div>
      {loaded ? <ReportFooter /> : <ReportFooterSketch />}
      <ConflictDialog />
      <ContinueDialog />
    </div>
  );
};

export default ReportPane;
