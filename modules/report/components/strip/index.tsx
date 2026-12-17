/**
 * The strip over the report's footer: a stack of rows, one per thing the report has to say at once
 * (`selectStripStack`, `modules/report/stripStack.ts`) — the past version on view (Restore this
 * version, Back to the latest), the check status ("Checking the report…", the Checks panel's count
 * with the time of the check), the case edited in another tab (Edit here instead), a save that
 * failed or waits for the network (no action: the journal resends it by itself), a key image being
 * added, a transient notice. Each row slides in and out on its own; rows on screen keep their
 * place and a new row joins at the bottom, nearest the footer. A click on a row's text opens
 * its side panel (Checks, History); its × closes the row until what it says changes. "Nothing to
 * check" and transient notices close by themselves after a moment. Each row is a notice plate
 * (`components/noticePlate`) tinted by its tone (`toneOf`). The text is
 * always shown whole, wrapping onto more lines in a narrow pane. The stack reports its height so the
 * text under it scrolls clear of it.
 */
import { useEffect, useRef, useState } from "react";
import {
  LuCheck,
  LuCheckCheck,
  LuHistory,
  LuListChecks,
  LuListX,
  LuLoaderCircle,
  LuPencil,
  LuInfo,
  LuUndo2,
  LuX,
} from "react-icons/lu";
import Button, { COMPACT } from "@/components/button";
import NoticePlate, { type NoticeTone } from "@/components/noticePlate";
import { usePresence } from "@/components/presence";
import { historyActions } from "@/modules/history/reducer";
import { formatUiString, useStrings } from "@/modules/i18n";
import styles from "@/modules/report/components/strip/index.module.scss";
import { REPORT_CONFIG } from "@/modules/report/config";
import { reportActions } from "@/modules/report/reducer";
import { selectStripStack } from "@/modules/report/selectors";
import { resolveReportStrings } from "@/modules/report/strings";
import {
  reasonKeyOf,
  type StripAction,
  type StripEntry,
} from "@/modules/report/stripStack";
import { selectSyncOpen } from "@/modules/workstation/selectors";
import { useAppDispatch, useAppSelector } from "@/store/hooks";

/** How long a transient message stays, in milliseconds. */
const TRANSIENT_MS = REPORT_CONFIG.timings.stripTransientMs;

/** A row on screen: shown, or leaving after its message ended. */
interface ShownRow {
  entry: StripEntry;
  leaving: boolean;
}

/**
 * Keeps the stack in the order its rows arrived: a row already on screen stays where it is (its
 * content updated), a row that ended stays at its place as leaving, and a new row joins at the
 * bottom, next to the footer.
 *
 * @param shown - Rows on screen now.
 * @param entries - Rows the stack holds now.
 * @returns The rows to draw, top to bottom.
 */
const mergeRows = (shown: ShownRow[], entries: StripEntry[]): ShownRow[] => {
  const rows: ShownRow[] = shown.map((row) => {
    const entry = entries.find((candidate) => candidate.id === row.entry.id);
    return entry ? { entry, leaving: false } : { ...row, leaving: true };
  });
  const arrived = entries
    .filter((entry) => !shown.some((row) => row.entry.id === entry.id))
    .map((entry) => ({ entry, leaving: false }));
  return [...rows, ...arrived];
};

/**
 * The plate tone of a row: the version on view and the case edited in another tab inform (they
 * say where the reader stands, nothing went wrong); open checks warn; a failure is an error; a
 * finished check or review with nothing left is a success; the rest (work in progress, waiting
 * for the network, a passing notice) stays neutral.
 *
 * @param entry - The row.
 * @returns The tone of its plate.
 */
const toneOf = (entry: StripEntry): NoticeTone =>
  entry.id === "version" || entry.id === "lock"
    ? "info"
    : entry.tone === "warn"
      ? "warn"
      : entry.tone === "error"
        ? "error"
        : entry.tone === "done"
          ? "success"
          : "neutral";

/** The glyph of a row: the version on view and work in progress their own, else the tone's. */
const iconOf = (entry: StripEntry) =>
  entry.id === "version"
    ? LuHistory
    : entry.tone === "busy"
      ? LuLoaderCircle
      : undefined;

/** The glyph of each action button. */
const ACTION_ICONS: Record<StripAction, typeof LuInfo> = {
  restore: LuUndo2,
  backToLatest: LuHistory,
  takeOver: LuPencil,
  applyAll: LuCheckCheck,
  dismissAll: LuListX,
  review: LuListChecks,
};

/** The glyphs of the bulk check actions when they act on the one open check. */
const SINGLE_ICONS: Partial<Record<StripAction, typeof LuInfo>> = {
  applyAll: LuCheck,
  dismissAll: LuX,
};

/** The look of each action button: Back to the latest leads, Fix all in the positive green. */
const ACTION_VARIANTS: Partial<Record<StripAction, string>> = {
  backToLatest: "primary",
  applyAll: "positive",
};

/**
 * @param props - The row.
 * @param props.row - What it says and whether it leaves.
 * @param props.onGone - Called once a leaving row finished sliding away.
 * @returns One row of the strip.
 */
const StripRow = ({
  row,
  onGone,
}: {
  row: ShownRow;
  onGone: (id: string) => void;
}) => {
  const dispatch = useAppDispatch();
  const strings = useStrings(resolveReportStrings);
  const caseId = useAppSelector((state) => state.report.data.caseId);
  const caseStatus = useAppSelector((state) => state.report.data.caseStatus);
  const restoring = useAppSelector(
    (state) => state.history.requests.restore === "pending",
  );
  const presence = usePresence<HTMLDivElement>(!row.leaving);
  const { entry } = row;
  useEffect(() => {
    if (!presence.mounted) onGone(entry.id);
  }, [presence.mounted, onGone, entry.id]);
  const syncOpen = useAppSelector(selectSyncOpen);
  const params: Record<string, string | number> = { ...entry.params };
  if (typeof params.reasonKey === "string")
    params.reason =
      strings.reasons[reasonKeyOf(params.reasonKey, syncOpen)] ??
      strings.reasons.unknown;
  const text = formatUiString(strings.strip[entry.key], params);
  // A message may carry a quiet tail (`<key>Meta` in the strings): set after a dot, smaller and dimmer.
  const metaKey = `${entry.key}Meta`;
  const meta =
    metaKey in strings.strip
      ? formatUiString(strings.strip[metaKey], params)
      : null;
  const body = (
    <>
      {text}
      {meta ? <span className={styles.meta}>{meta}</span> : null}
    </>
  );
  const signed = caseStatus === "on_hold" || caseStatus === "signed";
  // With one open check the bulk actions read as acting on it: Fix and Dismiss, not "all".
  const single = entry.id === "checks" && params.count === 1;
  const labels: Record<StripAction, string> = {
    restore: strings.history.restore,
    backToLatest: strings.strip.backToLatest,
    takeOver: strings.strip.takeOver,
    applyAll: single ? strings.strip.applyOne : strings.strip.applyAll,
    dismissAll: single ? strings.strip.dismissOne : strings.strip.dismissAll,
    review: strings.strip.review,
  };
  const run: Record<StripAction, () => void> = {
    restore: () => dispatch(historyActions.RESTORE_REQUESTED()),
    backToLatest: () => dispatch(historyActions.CLOSE_PREVIEW()),
    takeOver: () => caseId && dispatch(reportActions.TAKE_LOCK({ caseId })),
    applyAll: () => dispatch(reportActions.APPLY_ALL_CHECKS()),
    dismissAll: () => dispatch(reportActions.DISMISS_ALL_CHECKS()),
    review: () => dispatch(reportActions.SET_PANEL("checks")),
  };
  const opens = entry.opens;
  const openHint =
    opens === "checks" ? strings.strip.openChecks : strings.strip.openHistory;
  return (
    <div
      ref={presence.ref}
      className={styles.item}
      data-row={entry.id}
      {...presence.exitProps}
    >
      <div className={styles.clip}>
        <NoticePlate
          className={styles.row}
          tone={toneOf(entry)}
          Icon={iconOf(entry)}
          spin={entry.tone === "busy"}
          dismissLabel={strings.strip.dismiss}
          onDismiss={() =>
            dispatch(
              reportActions.DISMISS_STRIP({
                id: entry.id,
                signature: entry.signature,
              }),
            )
          }
          title={
            opens ? (
              <button
                type={"button"}
                className={`${styles.text} ${styles.open}`}
                aria-label={`${text}${meta ? `, ${meta}` : ""}. ${openHint}`}
                data-testid={entry.id === "checks" ? "check-status" : undefined}
                onClick={() => dispatch(reportActions.SET_PANEL(opens))}
              >
                {body}
              </button>
            ) : (
              <span className={styles.text}>{body}</span>
            )
          }
          actions={
            entry.actions.length ? (
              <>
                {entry.actions.map((action) => {
                  const ActionIcon =
                    (single && SINGLE_ICONS[action]) || ACTION_ICONS[action];
                  // A signed report takes no edits: neither Restore nor Fix all.
                  const blocked =
                    (action === "restore" || action === "applyAll") && signed;
                  return (
                    <Button
                      key={action}
                      variant={ACTION_VARIANTS[action] ?? "secondary"}
                      size={COMPACT}
                      Icon={ActionIcon}
                      disabled={blocked}
                      state={
                        action === "restore" && restoring ? "loading" : null
                      }
                      data-hint={
                        blocked
                          ? action === "restore"
                            ? strings.history.restoreSigned
                            : strings.strip.applyAllSigned
                          : action === "applyAll"
                            ? single
                              ? strings.strip.applyOneHint
                              : strings.strip.applyAllHint
                            : undefined
                      }
                      onClick={run[action]}
                    >
                      {labels[action]}
                    </Button>
                  );
                })}
              </>
            ) : null
          }
        />
      </div>
    </div>
  );
};

/**
 * @param props - The stack's listener.
 * @param props.onHeight - Called with the stack's height in pixels whenever it changes (0 when
 *   empty), so the text under it can scroll clear of it.
 * @returns The strip.
 */
export const ReportStrip = ({
  onHeight,
}: {
  onHeight?: (height: number) => void;
}) => {
  const dispatch = useAppDispatch();
  const entries = useAppSelector(selectStripStack);
  const strip = useAppSelector((state) => state.report.ui.strip);
  const [shown, setShown] = useState<ShownRow[]>([]);
  const [seen, setSeen] = useState<StripEntry[] | null>(null);
  if (entries !== seen) {
    setSeen(entries);
    setShown(mergeRows(shown, entries));
  }
  const onGone = useRef((id: string) =>
    setShown((rows) =>
      rows.filter((row) => !(row.leaving && row.entry.id === id)),
    ),
  ).current;
  // A transient notice passes after a moment.
  useEffect(() => {
    if (!strip || strip.tone === "busy") return;
    const timer = setTimeout(
      () => dispatch(reportActions.SET_STRIP(null)),
      TRANSIENT_MS,
    );
    return () => clearTimeout(timer);
  }, [dispatch, strip]);
  // "Nothing to check" says its word once and slides away; a new check result shows again.
  const cleanSignature = entries.find(
    (entry) => entry.id === "checks" && entry.key === "checksClean",
  )?.signature;
  useEffect(() => {
    if (!cleanSignature) return;
    const timer = setTimeout(
      () =>
        dispatch(
          reportActions.DISMISS_STRIP({
            id: "checks",
            signature: cleanSignature,
          }),
        ),
      TRANSIENT_MS,
    );
    return () => clearTimeout(timer);
  }, [dispatch, cleanSignature]);
  const stackRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const stack = stackRef.current;
    if (!stack || !onHeight) return;
    const observer = new ResizeObserver(() => onHeight(stack.offsetHeight));
    observer.observe(stack);
    return () => observer.disconnect();
  }, [onHeight]);
  return (
    <div
      ref={stackRef}
      className={styles.strip}
      role={"status"}
      aria-live={"polite"}
      data-testid={"report-strip"}
    >
      {shown.map((row) => (
        <StripRow key={row.entry.id} row={row} onGone={onGone} />
      ))}
    </div>
  );
};

export default ReportStrip;
