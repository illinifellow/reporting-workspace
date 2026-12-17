/**
 * The worklist pane: the reader's cases, as cards in a narrow pane and as a full table in a wide
 * one (the table while the pane holds every column at its least width, `config.yaml` `columns`).
 *
 * The toolbar (its own row under the pane header) holds the search and the status tabs with
 * their counts (Today, Drafts, On hold, Signed). A case opens with a press, or with ↑ ↓ and
 * Enter while the pane has the focus; the row under the keyboard cursor is outlined only while the
 * reader moves it with the keyboard (pointer use anywhere hides the outline), the open case lit.
 * The table shows the columns the reader chose in Settings → Workflow (`selectShownColumns`), each
 * header sorting the list (a second press flips the direction). Cases arrive in batches:
 * the next batch is asked for as the end of the list comes within `preloadPx` of view (or the
 * keyboard cursor moves past the last loaded row), and while a batch loads, skeletons stand in
 * for exactly the rows it will bring. A failed first load says so and offers to try again.
 */
import { Presence } from "@/components/presence";
import { NotAvailable } from "@/components/na";
import classnames from "classnames";
import { SexMark } from "@/components/sexmark";
import { Copy2Clipboard } from "@/components/copy2clipboard";
import { writeTextToClipboard } from "@/modules/clipboard";
import { useCallback, useEffect, useRef, useState } from "react";
import Button from "@/components/button";
import { EmptyState } from "@/components/emptyState";
import { valueRuns } from "@/components/paneSegments";
import Scroller from "@/components/scroller";
import { SKELETON_FILL, SkeletonText } from "@/components/skeleton";
import { useSkeletonFit } from "@/components/skeleton/fit";
import Search from "@/components/search";
import SegmentTabs from "@/components/segmentTabs";
import {
  DataGrid,
  EmProbe,
  gridMinWidth,
  useEmSize,
  type DataGridColumn,
} from "@/components/datagrid";
import { selectOpenCaseId } from "@/modules/case/selectors";
import { commandMark, useInvoke } from "@/modules/command/useCommand";
import { formatUiString, useStrings } from "@/modules/i18n";
import { PatientSheet } from "@/modules/patient";
import { logger } from "@/modules/logger";
import { noticesActions } from "@/modules/notices/reducer";
import { CaseCard, CaseCardSketch } from "@/modules/worklist/components/card";
import { StatusChip } from "@/modules/worklist/components/statusChip";
import {
  WORKLIST_COLUMNS,
  WORKLIST_CONFIG,
  type SortKey,
} from "@/modules/worklist/config";
import {
  formatPriorsSummary,
  formatStudyDate,
  formatEdited,
  formatExactTime,
  formatWaiting,
  readableDescription,
} from "@/modules/worklist/format";
import { worklistActions } from "@/modules/worklist/reducer";
import {
  selectCurrentList,
  selectFetchedAt,
  selectGetCasesRequest,
  selectGetMoreCasesRequest,
  selectHasMoreCases,
  selectPlaceholderCount,
  selectSearchTotals,
  selectShownColumns,
  selectTabCounts,
  selectVisibleCases,
  selectWorklistCursorId,
  selectWorklistCursorShown,
  selectWorklistQuery,
  selectWorklistSort,
  selectWorklistTab,
} from "@/modules/worklist/selectors";
import { formatAge } from "@/modules/patient/format";
import { resolvePatientStrings } from "@/modules/patient/strings";
import { resolveWorklistStrings } from "@/modules/worklist/strings";
import type { WorklistCase } from "@/modules/worklist/types";
import { useNow } from "@/modules/worklist/useNow";
import styles from "@/modules/worklist/index.module.scss";
import { useAppDispatch, useAppSelector } from "@/store/hooks";

/**
 * Follows an element's width, once per resize.
 *
 * @returns A ref for the element, its content width in px (0 before the first measurement) and
 *   the table rows' side inset there (`--datagridRowInset`, resolved), px.
 */
const useWidth = () => {
  const ref = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ width: 0, inset: 0 });
  useEffect(() => {
    const element = ref.current;
    if (!element) return;
    const inset = () =>
      parseFloat(
        getComputedStyle(element).getPropertyValue("--datagridRowInset"),
      ) || 0;
    setSize({ width: element.clientWidth, inset: inset() });
    const observer = new ResizeObserver(([entry]) =>
      setSize({ width: entry.contentRect.width, inset: inset() }),
    );
    observer.observe(element);
    return () => observer.disconnect();
  }, []);
  return [ref, size] as const;
};

/**
 * Unseen stand-ins for a placeholder row's words (figure spaces), as wide as a typical value; an
 * unread case, the most common, shows no priors and no edit time, so those cells hold one mark.
 */
const SKETCH_WORDS = {
  name: "\u2007".repeat(16),
  demo: "\u2007".repeat(7),
  region: "\u2007".repeat(6),
  description: "\u2007".repeat(30),
  accession: "\u2007".repeat(12),
  time: "\u2007".repeat(8),
  none: "\u2007",
} as const;

/** @returns The worklist pane. */
export const Worklist = () => {
  const dispatch = useAppDispatch();
  const invoke = useInvoke();
  const strings = useStrings(resolveWorklistStrings);
  const patientStrings = useStrings(resolvePatientStrings);
  const cases = useAppSelector(selectVisibleCases);
  const tab = useAppSelector(selectWorklistTab);
  const query = useAppSelector(selectWorklistQuery);
  const sort = useAppSelector(selectWorklistSort);
  const counts = useAppSelector(selectTabCounts);
  const cursorId = useAppSelector(selectWorklistCursorId);
  const cursorShown = useAppSelector(selectWorklistCursorShown);
  const outlinedId = cursorShown ? cursorId : null;
  const openId = useAppSelector(selectOpenCaseId);
  const request = useAppSelector(selectGetCasesRequest);
  const fetchedAt = useAppSelector(selectFetchedAt);
  const list = useAppSelector(selectCurrentList);
  const knownPlaceholders = useAppSelector(selectPlaceholderCount);
  // Rows still to come: the real count once the totals are known; on a first load without them,
  // as many sketched cards as fill the pane.
  const totals = useAppSelector(selectSearchTotals);
  const fillPane = !totals && !list && knownPlaceholders > 0;
  const hasMore = useAppSelector(selectHasMoreCases);
  const moreRequest = useAppSelector(selectGetMoreCasesRequest);
  const reachEnd = useCallback(
    () => dispatch(worklistActions.GET_MORE_CASES()),
    [dispatch],
  );
  const shown = useAppSelector(selectShownColumns);
  const now = useNow(
    cases.some((item) => item.status === "on_hold"),
    WORKLIST_CONFIG.waitingTickMs,
  );
  const [bodyRef, { width, inset }] = useWidth();
  const [emProbeRef, em] = useEmSize();
  // The table while the pane holds every shown column at its least width, else the cards.
  const wide =
    width >=
    gridMinWidth(shown.map((column) => WORKLIST_COLUMNS[column])) * em +
      inset * 2;
  // Measured once the cards' list, or the table's body, is in the pane.
  const sketchFit = useSkeletonFit<HTMLUListElement>(1, fillPane && !wide);
  const tableFit = useSkeletonFit<HTMLDivElement>(1, fillPane && wide);
  const placeholders = fillPane
    ? (wide ? tableFit : sketchFit).count
    : knownPlaceholders;
  useEffect(() => {
    if (!cursorId) return;
    bodyRef.current
      ?.querySelector(`[data-case="${cursorId}"]`)
      ?.scrollIntoView({ block: "nearest" });
  }, [cursorId, bodyRef]);
  // Pointer use anywhere ends keyboard navigation of the list, as `:focus-visible` would.
  useEffect(() => {
    if (!cursorShown) return;
    const hide = () => dispatch(worklistActions.HIDE_CURSOR());
    document.addEventListener("pointerdown", hide, { once: true });
    return () => document.removeEventListener("pointerdown", hide);
  }, [cursorShown, dispatch]);
  // A press opens the case, or closes it when it is the open one.
  const open = (id: string) => dispatch(worklistActions.TOGGLE_CASE(id));
  const copyFailed = (error: unknown) => {
    logger.error("accession copy failed", {}, error);
    dispatch(
      noticesActions.SHOW({ kind: "error", message: strings.copyFailed }),
    );
  };
  const sortHeader = (key: SortKey) => () => (
    <button
      type={"button"}
      className={styles.sortHeader}
      aria-sort={
        sort.key === key
          ? sort.direction === "asc"
            ? "ascending"
            : "descending"
          : undefined
      }
      data-hint={formatUiString(strings.sortBy, {
        column: strings.columns[key],
      })}
      {...commandMark("worklist.sortBy", { column: key })}
      onClick={() => invoke("worklist.sortBy", { column: key })}
    >
      <span className={"truncate"}>{strings.columns[key]}</span>
      <Presence<HTMLSpanElement> open={sort.key === key}>
        {({ ref, exitProps }) => (
          <span
            ref={ref}
            {...exitProps}
            className={styles.sortMark}
            aria-hidden={"true"}
          >
            {sort.direction === "asc" ? "↑" : "↓"}
          </span>
        )}
      </Presence>
    </button>
  );
  const columnsById: Record<SortKey, DataGridColumn<WorklistCase, SortKey>> = {
    patientName: {
      placeholderCell: <SkeletonText>{SKETCH_WORDS.name}</SkeletonText>,
      ...WORKLIST_COLUMNS.patientName,
      heading: sortHeader("patientName"),
      cell: (item) => (
        <button
          type={"button"}
          className={`${styles.rowButton} truncate`}
          data-case={item.id}
          aria-label={formatUiString(strings.open, { name: item.patientName })}
          onClick={() => open(item.id)}
        >
          {item.patientName}
        </button>
      ),
    },
    ageYears: {
      placeholderCell: (
        <SkeletonText className={"mono"}>{SKETCH_WORDS.demo}</SkeletonText>
      ),
      heading: sortHeader("ageYears"),
      ...WORKLIST_COLUMNS.ageYears,
      cell: (item) => (
        <span className={"mono"}>
          {formatAge(item.ageYears, patientStrings)} ·{" "}
          <SexMark sex={item.sex} />
        </span>
      ),
    },
    region: {
      placeholderCell: <SkeletonText>{SKETCH_WORDS.region}</SkeletonText>,
      heading: sortHeader("region"),
      ...WORKLIST_COLUMNS.region,
      cell: (item) => (
        <span className={"truncate"}>{strings.regions[item.region]}</span>
      ),
    },
    description: {
      placeholderCell: <SkeletonText>{SKETCH_WORDS.description}</SkeletonText>,
      heading: sortHeader("description"),
      ...WORKLIST_COLUMNS.description,
      cell: (item) => (
        <span
          className={"truncate"}
          data-hint={readableDescription(item.description)}
          data-hint-clipped={""}
        >
          {readableDescription(item.description)}
        </span>
      ),
    },
    accession: {
      placeholderCell: (
        <span className={`${styles.copyCell} ${styles._sketch} mono`}>
          <SkeletonText>{SKETCH_WORDS.accession}</SkeletonText>
        </span>
      ),
      heading: sortHeader("accession"),
      ...WORKLIST_COLUMNS.accession,
      cell: (item) => (
        <span className={`${styles.copyCell} mono`}>
          <Copy2Clipboard
            text={item.accession}
            copyAriaLabel={formatUiString(strings.copyAccession, {
              accession: item.accession,
            })}
            writeToClipboard={writeTextToClipboard}
            onCopyFailed={copyFailed}
          />
        </span>
      ),
    },
    studyDate: {
      placeholderCell: (
        <SkeletonText className={"mono"}>
          {formatStudyDate(new Date().toISOString())}
        </SkeletonText>
      ),
      heading: sortHeader("studyDate"),
      ...WORKLIST_COLUMNS.studyDate,
      cell: (item) => (
        <span
          className={"mono"}
          data-hint={formatStudyDate(item.studyDate, true)}
        >
          {formatStudyDate(item.studyDate)}
        </span>
      ),
    },
    receivedAt: {
      placeholderCell: <SkeletonText>{SKETCH_WORDS.time}</SkeletonText>,
      heading: sortHeader("receivedAt"),
      ...WORKLIST_COLUMNS.receivedAt,
      cell: (item) => (
        <span
          className={styles.muted}
          data-hint={formatUiString(strings.receivedAt, {
            time: formatExactTime(item.receivedAt),
          })}
        >
          {valueRuns(formatEdited(item.receivedAt, now, strings))}
        </span>
      ),
    },
    waiting: {
      placeholderCell: <SkeletonText>{SKETCH_WORDS.time}</SkeletonText>,
      heading: sortHeader("waiting"),
      ...WORKLIST_COLUMNS.waiting,
      cell: (item) => (
        <span
          className={styles.muted}
          data-hint={formatUiString(strings.receivedAt, {
            time: formatExactTime(item.receivedAt),
          })}
        >
          {WORKLIST_CONFIG.waitingShownFor.includes(item.status) ? (
            valueRuns(formatWaiting(item.receivedAt, now, strings))
          ) : (
            <NotAvailable label={strings.notAvailable} />
          )}
        </span>
      ),
    },
    priorsCount: {
      placeholderCell: <SkeletonText>{SKETCH_WORDS.none}</SkeletonText>,
      heading: sortHeader("priorsCount"),
      ...WORKLIST_COLUMNS.priorsCount,
      cell: (item) => (
        <span
          className={"truncate"}
          data-hint={formatPriorsSummary(
            item.priorsCount,
            item.lastPriorDate,
            strings,
          )}
        >
          {item.priorsCount && item.lastPriorDate ? (
            <>
              <span className={"mono"}>{item.priorsCount}</span>
              <span className={styles.muted}>
                {` · ${formatStudyDate(item.lastPriorDate)}`}
              </span>
            </>
          ) : (
            <NotAvailable label={strings.notAvailable} />
          )}
        </span>
      ),
    },
    keyImagesCount: {
      placeholderCell: <SkeletonText>{SKETCH_WORDS.none}</SkeletonText>,
      heading: sortHeader("keyImagesCount"),
      ...WORKLIST_COLUMNS.keyImagesCount,
      cell: (item) => (
        <span className={"mono"}>
          {item.keyImagesCount || <NotAvailable label={strings.notAvailable} />}
        </span>
      ),
    },
    status: {
      placeholderCell: (
        <StatusChip
          status={"unread"}
          holdUntil={null}
          now={0}
          className={SKELETON_FILL}
        />
      ),
      heading: sortHeader("status"),
      ...WORKLIST_COLUMNS.status,
      cell: (item) => (
        <StatusChip status={item.status} holdUntil={item.holdUntil} now={now} />
      ),
    },
    updatedAt: {
      placeholderCell: <SkeletonText>{SKETCH_WORDS.none}</SkeletonText>,
      heading: sortHeader("updatedAt"),
      ...WORKLIST_COLUMNS.updatedAt,
      cell: (item) => (
        <span
          className={styles.muted}
          data-hint={formatExactTime(item.updatedAt)}
        >
          {WORKLIST_CONFIG.editedShownFor.includes(item.status) ? (
            valueRuns(formatEdited(item.updatedAt, now, strings))
          ) : (
            <NotAvailable label={strings.notAvailable} />
          )}
        </span>
      ),
    },
  };
  const columns = shown.map((column) => columnsById[column]);
  const failed = !list && request === "failure";
  const empty = !failed && !placeholders && cases.length === 0;
  const mayLoadMore =
    hasMore &&
    request !== "pending" &&
    moreRequest !== "pending" &&
    moreRequest !== "failure";
  return (
    <div className={styles.worklist} data-surface={"worklist"}>
      <div className={styles.toolbar} data-pane-toolbar>
        <Search
          className={styles.search}
          value={query}
          placeholder={strings.search}
          clearInputAriaLabel={strings.searchClear}
          onChange={(text) => dispatch(worklistActions.SET_QUERY(text))}
        />
        <div className={styles.tabs}>
          <SegmentTabs
            segments={WORKLIST_CONFIG.tabs.map((entry) => ({
              key: entry.id,
              label: strings.tabs[entry.id],
              accent: entry.accent,
              count: fetchedAt === null ? null : counts[entry.id],
            }))}
            activeKeys={[tab]}
            onSelect={(key) => invoke(`worklist.tab.${key}`)}
            variant={"calm"}
          />
        </div>
      </div>
      <Scroller
        boxRef={bodyRef}
        casts
        className={classnames(styles.body, { [styles._wide]: wide })}
        onReachEnd={mayLoadMore ? reachEnd : undefined}
        reachEndMargin={WORKLIST_CONFIG.preloadPx}
      >
        <EmProbe probeRef={emProbeRef} />
        {failed ? (
          <EmptyState title={strings.failed.title} body={strings.failed.body}>
            <Button
              variant={"secondary"}
              size={"small"}
              {...commandMark("worklist.refresh")}
              onClick={() => invoke("worklist.refresh")}
            >
              {strings.failed.retry}
            </Button>
          </EmptyState>
        ) : empty ? (
          <EmptyState
            title={query ? strings.noMatches.title : strings.empty.title}
            body={query ? strings.noMatches.body : strings.empty.body}
          />
        ) : wide ? (
          <DataGrid<WorklistCase, SortKey>
            className={styles.table}
            rows={cases}
            columns={columns}
            rowId={(item) => item.id}
            isCurrent={(item) => item.id === openId}
            drawer={(item) => (
              <PatientSheet
                caseId={item.id}
                open={item.id === openId}
                className={styles.rowSheet}
              />
            )}
            rowClassName={(item) =>
              classnames(styles.row, {
                [styles._cursor]: item.id === outlinedId,
              })
            }
            empty={null}
            placeholders={placeholders}
            bodyRef={tableFit.ref}
          />
        ) : null}
        {!wide && !failed && !empty ? (
          <ul ref={sketchFit.ref} className={styles.cards}>
            {cases.map((item) => (
              <li key={item.id}>
                <CaseCard
                  item={item}
                  current={item.id === outlinedId}
                  open={item.id === openId}
                  now={now}
                  onOpen={open}
                  onCopyFailed={copyFailed}
                />
                <PatientSheet
                  caseId={item.id}
                  open={item.id === openId}
                  className={styles.cardSheet}
                />
              </li>
            ))}
            {Array.from({ length: placeholders }, (_unused, index) => (
              <li key={`placeholder${index}`} data-placeholder>
                <CaseCardSketch />
              </li>
            ))}
          </ul>
        ) : null}
      </Scroller>
    </div>
  );
};

export default Worklist;
