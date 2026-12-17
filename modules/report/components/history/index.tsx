/**
 * The History panel: every version of the report on its own row. The first line holds the time,
 * characters added (green) and removed (red), each naming its count in the hover hint, and a Current
 * or On view mark; the second line holds an excerpt of the changed text, the kind label for
 * anything but a plain edit (Prefill, Restored, Signed, Reopened, Not used, Generate conclusion) and
 * the key images added or removed, cut with an ellipsis.
 * The newest version is tinted and marked Current; the one on view is ringed and marked On view. Picking a version shows it read-only with its difference
 * to the one before; the strip's row for it offers "Restore this version", which saves it as a new version.
 */
import classnames from "classnames";
import Button from "@/components/button";
import { Chip } from "@/components/chip";
import { SKELETON_FILL, SkeletonText } from "@/components/skeleton";
import { HISTORY_CONFIG } from "@/modules/history/config";
import { REPORT_CONFIG } from "@/modules/report/config";
import { historyActions } from "@/modules/history/reducer";
import {
  selectHistory,
  selectHistoryVersions,
} from "@/modules/history/selectors";
import { formatUiString, useStrings } from "@/modules/i18n";
import styles from "@/modules/report/components/history/index.module.scss";
import {
  SIDE_PANEL_ROW,
  SidePanel,
  SidePanelEmpty,
  SidePanelPresence,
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

/** Rows the panel sketches when the report does not say how many versions it has. */
const HISTORY_SKETCH_ROWS = REPORT_CONFIG.historySketchRows;
/** Unseen stand-in for a row's word counts in the sketch: as wide as a short count. */
const SKETCH_STATS = "\u2007".repeat(4);
/** Unseen stand-in for a row's second line in the sketch: as wide as a short excerpt. */
const SKETCH_DETAIL = "\u2007".repeat(24);
/**
 * Formats a version time: the day, then the clock time. The day carries no year in the current year.
 *
 * @param iso - ISO time.
 * @returns The day and the clock time, in the reader's date format.
 */
const timeLabel = (iso: string): string => {
  const date = new Date(iso);
  const day =
    date.getFullYear() === new Date().getFullYear()
      ? formatDateTime(date, "versionDay")
      : formatDateTime(date, "day");
  return `${day} ${formatDateTime(date, "clock")}`;
};

/** Characters added and removed by a version, as a diff counts them. */
interface ChangeCounts {
  added: number;
  removed: number;
}

/**
 * Reads a version's change counts. Characters added and removed when the version carries them;
 * otherwise words added and removed; otherwise its net character change, as added or removed.
 *
 * @param stats - The version's stats.
 * @returns Added and removed counts, both zero or positive.
 */
export const changeCountsOf = (stats: VersionMeta["stats"]): ChangeCounts => {
  if (stats.charsAdded !== undefined)
    return { added: stats.charsAdded, removed: stats.charsRemoved ?? 0 };
  if (stats.wordsAdded !== undefined)
    return { added: stats.wordsAdded, removed: stats.wordsRemoved ?? 0 };
  return stats.charsDelta > 0
    ? { added: stats.charsDelta, removed: 0 }
    : { added: 0, removed: -stats.charsDelta };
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

/**
 * @param props.presence - The report pane's presence of the panel (its slide in and out), or omitted.
 * @returns The History panel.
 */
export const HistoryPanel = ({
  presence,
}: {
  presence?: SidePanelPresence;
}) => {
  const dispatch = useAppDispatch();
  const strings = useStrings(resolveReportStrings);
  const history = useAppSelector(selectHistory);
  const versions = useAppSelector(selectHistoryVersions);
  const report = useAppSelector(selectReport);
  const caseId = report.data.caseId;
  const selected = history.ui.selectedSeq;
  const latestSeq = versions[0]?.seq ?? null;
  // The sketch draws as many rows as the first page will hold: the report's latest version number
  // is its version count (versions are numbered from 1), else the usual count. The newest row is
  // drawn current, its tint and mark, as the list will draw it.
  const sketchRows =
    report.data.baseSeq > 0
      ? Math.min(report.data.baseSeq, HISTORY_CONFIG.pageSize)
      : HISTORY_SKETCH_ROWS;
  const sketchTime = timeLabel(new Date().toISOString());
  const row = (version: VersionMeta) => {
    const words = changeCountsOf(version.stats);
    const images = imagesOf(version.stats, strings);
    const { summary } = strings.history;
    // The second line says what the version changed: an excerpt of the changed text, then its kind
    // (Restored, Generate conclusion) and its key images, one line, cut with an ellipsis.
    const excerpt = version.stats.excerpt ?? "";
    const detail = [
      version.kind === "edit" ? "" : strings.history.kinds[version.kind],
      images,
    ]
      .filter(Boolean)
      .join(" · ");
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
        onClick={() => dispatch(historyActions.SELECT({ seq: version.seq }))}
      >
        <span className={styles.line}>
          <span className={styles.time}>{timeLabel(version.createdAt)}</span>
          <span className={styles.stats}>
            {words.added ? (
              <span
                className={styles.added}
                data-hint={formatUiString(summary.addedHint, {
                  count: words.added,
                })}
              >
                {formatUiString(summary.added, { count: words.added })}
              </span>
            ) : null}
            {words.removed ? (
              <span
                className={styles.removed}
                data-hint={formatUiString(summary.removedHint, {
                  count: words.removed,
                })}
              >
                {formatUiString(summary.removed, { count: words.removed })}
              </span>
            ) : null}
          </span>
          {current || shown ? (
            <Chip className={styles.mark} tone={shown ? "warn" : "accent"}>
              {shown ? strings.history.shown : strings.history.current}
            </Chip>
          ) : null}
          {excerpt || detail ? (
            <span className={styles.detail}>
              {excerpt ? (
                <span className={styles.excerpt}>{excerpt}</span>
              ) : null}
              {excerpt && detail ? " · " : null}
              {detail ? <span data-type>{detail}</span> : null}
            </span>
          ) : null}
        </span>
      </button>
    );
  };
  return (
    <SidePanel
      presence={presence}
      onResize={(axis, size) =>
        dispatch(reportActions.SET_PANEL_SIZE({ axis, size }))
      }
      title={strings.panels.history}
      closeLabel={strings.panels.close}
      onClose={() => {
        dispatch(historyActions.CLOSE_PREVIEW());
        dispatch(reportActions.SET_PANEL(null));
      }}
    >
      {history.requests.list === "pending" && !history.data.versions.length ? (
        <div
          aria-busy={"true"}
          aria-label={strings.history.loading}
          className={SIDE_PANEL_ROW.list}
        >
          {Array.from({ length: sketchRows }, (_unused, index) => (
            <span
              key={index}
              className={SIDE_PANEL_ROW.row}
              data-current={index === 0 || undefined}
            >
              <span className={styles.line}>
                <span className={styles.time}>
                  <SkeletonText>{sketchTime}</SkeletonText>
                </span>
                <span className={styles.stats}>
                  <span className={styles.added}>
                    <SkeletonText>{SKETCH_STATS}</SkeletonText>
                  </span>
                </span>
                {index === 0 ? (
                  <Chip className={classnames(styles.mark, SKELETON_FILL)}>
                    {strings.history.current}
                  </Chip>
                ) : null}
                <span className={styles.detail}>
                  <SkeletonText>{SKETCH_DETAIL}</SkeletonText>
                </span>
              </span>
            </span>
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
          {versions.map((version) => row(version))}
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
