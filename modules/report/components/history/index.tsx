/**
 * The History panel: the report's versions grouped into editing sessions (consecutive saves with
 * short pauses), one dense line each: time (exact on hover), kind label (Prefill, Restored, Signed,
 * Not used, Generate conclusion), words added in green and removed in red as a diff counts them,
 * key images, the number of saves. The newest version is tinted and marked Current; the one on
 * view is ringed and marked On view. A session opens into its single versions. Picking a version shows it read-only with its difference
 * to the one before; "Restore this version" saves it as a new version (not for a signed report).
 */
import { LuChevronDown, LuChevronRight } from "react-icons/lu";
import Button from "@/components/button";
import { Skeleton } from "@/components/skeleton";
import { REPORT_CONFIG } from "@/modules/report/config";
import { historyActions } from "@/modules/history/reducer";
import type { HistorySession } from "@/modules/history/group";
import {
  selectHistory,
  selectHistorySessions,
} from "@/modules/history/selectors";
import { formatUiString, useStrings } from "@/modules/i18n";
import styles from "@/modules/report/components/history/index.module.scss";
import {
  SIDE_PANEL_ROW,
  SidePanel,
  SidePanelEmpty,
} from "@/modules/report/components/sidePanel";
import { reportActions } from "@/modules/report/reducer";
import { selectReport } from "@/modules/report/selectors";
import type { VersionMeta } from "@/modules/report/services";
import {
  resolveReportStrings,
  type ReportStrings,
} from "@/modules/report/strings";
import { useAppDispatch, useAppSelector } from "@/store/hooks";
import { formatDateTime } from "@/modules/datetime";

/** Session rows the panel sketches while the first page of versions loads. */
const HISTORY_SKETCH_ROWS = REPORT_CONFIG.historySketchRows;
/**
 * Formats a version time: the clock time, the day before it when not today.
 *
 * @param iso - ISO time.
 * @param strings - Report copy.
 * @returns "14:32", "Yesterday 09:10" or "12 Mar 2024, 09:10".
 */
const timeLabel = (iso: string, strings: ReportStrings): string => {
  const date = new Date(iso);
  const clock = formatDateTime(date, "clock");
  const today = new Date();
  const yesterday = new Date(today.getTime() - 86_400_000);
  if (date.toDateString() === today.toDateString()) return clock;
  if (date.toDateString() === yesterday.toDateString())
    return `${strings.history.yesterday} ${clock}`;
  return `${formatDateTime(date, "day")}, ${clock}`;
};

/** Words added and removed by a version or session, as a diff counts them. */
interface WordCounts {
  added: number;
  removed: number;
}

/**
 * Reads a version's or session's word counts; a version saved before they were counted falls back
 * to its net character change (about six characters a word).
 *
 * @param stats - Summed stats.
 * @returns Words added and removed.
 */
export const wordCountsOf = (stats: VersionMeta["stats"]): WordCounts => {
  if (stats.wordsAdded !== undefined)
    return { added: stats.wordsAdded, removed: stats.wordsRemoved ?? 0 };
  const words = stats.charsDelta
    ? Math.max(1, Math.round(Math.abs(stats.charsDelta) / 6))
    : 0;
  return stats.charsDelta > 0
    ? { added: words, removed: 0 }
    : { added: 0, removed: words };
};

/**
 * Writes the key image part of a summary.
 *
 * @param stats - Summed stats.
 * @param strings - Report copy.
 * @returns "1 image added, 2 images removed", or an empty string.
 */
const imagesOf = (
  stats: VersionMeta["stats"],
  strings: ReportStrings,
): string => {
  const { summary } = strings.history;
  const parts: string[] = [];
  if (stats.keyImagesAdded)
    parts.push(
      stats.keyImagesAdded === 1
        ? summary.imageAdded
        : formatUiString(summary.imagesAdded, { count: stats.keyImagesAdded }),
    );
  if (stats.keyImagesRemoved)
    parts.push(
      stats.keyImagesRemoved === 1
        ? summary.imageRemoved
        : formatUiString(summary.imagesRemoved, {
            count: stats.keyImagesRemoved,
          }),
    );
  return parts.join(", ");
};

/** @returns The History panel. */
export const HistoryPanel = () => {
  const dispatch = useAppDispatch();
  const strings = useStrings(resolveReportStrings);
  const history = useAppSelector(selectHistory);
  const sessions = useAppSelector(selectHistorySessions);
  const report = useAppSelector(selectReport);
  const caseId = report.data.caseId;
  const signed =
    report.data.caseStatus === "on_hold" || report.data.caseStatus === "signed";
  const selected = history.ui.selectedSeq;
  const latestSeq = history.data.versions[0]?.seq ?? null;
  const row = (version: VersionMeta, session?: HistorySession) => {
    const stats = session?.stats ?? version.stats;
    const words = wordCountsOf(stats);
    const images = imagesOf(stats, strings);
    const { summary } = strings.history;
    const saves =
      session && session.versions.length > 1 ? session.versions.length : 0;
    const current = version.seq === latestSeq;
    const shown = selected === version.seq;
    return (
      <button
        key={version.seq}
        type={"button"}
        className={SIDE_PANEL_ROW.row}
        data-current={current || undefined}
        data-selected={shown || undefined}
        aria-current={shown ? "true" : undefined}
        title={formatDateTime(version.createdAt, "exact")}
        onClick={() =>
          dispatch(
            historyActions.SELECT({
              seq: version.seq,
              // A session row is compared with the version before its first save, as its summary is.
              baseSeq: (session?.versions.at(-1)?.seq ?? version.seq) - 1,
            }),
          )
        }
      >
        <span className={SIDE_PANEL_ROW.rowLine}>
          <span className={styles.time}>
            {timeLabel(version.createdAt, strings)}
          </span>
          {version.kind === "edit" ? null : (
            <span className={styles.kind} data-kind={version.kind}>
              {strings.history.kinds[version.kind]}
            </span>
          )}
          <span className={styles.stats}>
            {words.added ? (
              <span
                className={styles.added}
                title={formatUiString(summary.addedTitle, {
                  count: words.added,
                })}
              >
                {formatUiString(summary.added, { count: words.added })}
              </span>
            ) : null}
            {words.removed ? (
              <span
                className={styles.removed}
                title={formatUiString(summary.removedTitle, {
                  count: words.removed,
                })}
              >
                {formatUiString(summary.removed, { count: words.removed })}
              </span>
            ) : null}
            {images ? <span className={styles.images}>{images}</span> : null}
          </span>
          {current || shown ? (
            <span
              className={styles.mark}
              data-mark={shown ? "shown" : "current"}
            >
              {shown ? strings.history.shown : strings.history.current}
            </span>
          ) : null}
          {saves ? (
            <span className={SIDE_PANEL_ROW.rowMeta}>
              {formatUiString(strings.history.session, { count: saves })}
            </span>
          ) : null}
        </span>
      </button>
    );
  };
  return (
    <SidePanel
      title={strings.panels.history}
      closeLabel={strings.panels.close}
      onClose={() => {
        dispatch(historyActions.CLOSE_PREVIEW());
        dispatch(reportActions.SET_PANEL(null));
      }}
      footer={
        history.data.preview ? (
          <Button
            variant={"secondary"}
            className={styles.restore}
            disabled={signed}
            title={signed ? strings.history.restoreSigned : undefined}
            state={history.requests.restore === "pending" ? "loading" : null}
            onClick={() => dispatch(historyActions.RESTORE_REQUESTED())}
          >
            {strings.history.restore}
          </Button>
        ) : undefined
      }
    >
      {history.requests.list === "pending" && !history.data.versions.length ? (
        <div
          aria-busy={"true"}
          aria-label={strings.history.loading}
          className={SIDE_PANEL_ROW.list}
        >
          {Array.from({ length: HISTORY_SKETCH_ROWS }, (_unused, index) => (
            <div key={index} className={styles.session}>
              <div className={styles.sessionHead}>
                <span className={styles.chevronSpace} />
                <span className={styles.sketchRow}>
                  <Skeleton shape={"bar"} className={styles.sketchTime} />
                  <Skeleton shape={"bar"} className={styles.sketchSummary} />
                </span>
              </div>
            </div>
          ))}
        </div>
      ) : !history.data.versions.length ? (
        <SidePanelEmpty>
          {history.requests.list === "failure" &&
          history.errors.list !== "NOT_FOUND"
            ? strings.history.failed
            : strings.history.empty}
        </SidePanelEmpty>
      ) : (
        <div className={SIDE_PANEL_ROW.list}>
          {sessions.map((session) => {
            const expanded = history.ui.expanded.includes(session.latest.seq);
            const many = session.versions.length > 1;
            return (
              <div key={session.latest.seq} className={styles.session}>
                <div className={styles.sessionHead}>
                  {many ? (
                    <Button
                      variant={"icon"}
                      size={"small"}
                      Icon={expanded ? LuChevronDown : LuChevronRight}
                      aria-expanded={expanded}
                      aria-label={formatUiString(strings.history.session, {
                        count: session.versions.length,
                      })}
                      onClick={() =>
                        dispatch(
                          historyActions.TOGGLE_SESSION(session.latest.seq),
                        )
                      }
                    />
                  ) : (
                    <span
                      className={styles.chevronSpace}
                      aria-hidden={"true"}
                    />
                  )}
                  {row(session.latest, session)}
                </div>
                {expanded ? (
                  <div className={styles.versions}>
                    {session.versions.slice(1).map((version) => row(version))}
                  </div>
                ) : null}
              </div>
            );
          })}
          {history.data.nextCursor && caseId ? (
            <Button
              variant={"ghost"}
              size={"small"}
              state={history.requests.list === "pending" ? "loading" : null}
              onClick={() =>
                dispatch(historyActions.GET_VERSIONS({ caseId, more: true }))
              }
            >
              {strings.history.more}
            </Button>
          ) : null}
        </div>
      )}
    </SidePanel>
  );
};

export default HistoryPanel;
