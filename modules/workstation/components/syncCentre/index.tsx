/**
 * The sync centre: a popover beside the Sync item of the side bar, reading the outbound journal
 * (`modules/outbox`), in one of three states.
 * - Saved: one line, "Everything is saved", with the time the last change reached the server.
 * - Waiting or failing: one summary line, then every change in the journal in sending order, each a
 *   row: what it is and its case (patient and study from the worklist, else its accession), what it
 *   carries (minutes of reading time), when it was made and how many times it was tried, its state,
 *   and for a refused one why, in the reader's words; a fixed actions column, faint at rest, holds
 *   "Retry" (refused), "Discard" (not while sending) and "Open the case". Discarding a change that
 *   loses the reader's work (`confirmDiscardKinds`: report text, signature…) first says what is lost
 *   and asks. Under the list: "Retry all" and, with more than one refused, "Discard all refused";
 *   with nothing refused, "Send now" for what waits.
 * - Offline: one line saying the changes are kept on this computer, and the list.
 * Escape or a press outside closes it.
 */
import { useEffect, useState } from "react";
import {
  LuCircleCheck,
  LuCloudOff,
  LuFolderOpen,
  LuRotateCw,
  LuTrash2,
  LuTriangleAlert,
  LuX,
} from "react-icons/lu";
import Button from "@/components/button";
import { usePresence } from "@/components/presence";
import { formatUiString, useStrings } from "@/modules/i18n";
import {
  isConfirmDiscardKind,
  outboxActions,
  selectOutboxConnection,
  selectOutboxItems,
  selectOutboxLastSentAt,
  type OutboxItem,
} from "@/modules/outbox";
import { workstationActions } from "@/modules/workstation/reducer";
import {
  resolveWorkstationStrings,
  type WorkstationStrings,
} from "@/modules/workstation/strings";
import styles from "@/modules/workstation/components/syncCentre/index.module.scss";
import { selectReportSavedAt } from "@/modules/report/selectors";
import { useAppDispatch, useAppSelector } from "@/store/hooks";
import { formatDateTime } from "@/modules/datetime";
import { worklistActions } from "@/modules/worklist/reducer";
import type { WorklistCase } from "@/modules/worklist/types";
import type { RootState } from "@/store/state";

/** @param at - Epoch ms. @returns The time as `HH:MM`. */
const clock = (at: number) => formatDateTime(at, "clock");

/**
 * Why the server did not take a change, in the reader's words.
 *
 * @param item - The change.
 * @param reasons - Reason copy.
 * @returns The reason, or `null` when nothing failed yet.
 */
const reasonOf = (
  item: OutboxItem,
  reasons: WorkstationStrings["sync"]["reasons"],
): string | null => {
  if (!item.error) return null;
  if (item.error.code && reasons[item.error.code])
    return reasons[item.error.code];
  if (item.error.status === 0) return reasons.network;
  return item.error.status >= 500 || item.error.status === 429
    ? reasons.status5xx
    : reasons.status4xx;
};

type SyncStrings = WorkstationStrings["sync"];

/**
 * When a change was made, in the reader's words.
 *
 * @param at - Epoch ms.
 * @param strings - Sync copy.
 * @returns "made today at 15:20", or "made 16 Dec 2026 at 15:20" for another day.
 */
const madeOf = (at: number, strings: SyncStrings): string =>
  formatDateTime(at, "day") === formatDateTime(Date.now(), "day")
    ? formatUiString(strings.madeToday, { time: clock(at) })
    : formatUiString(strings.madeOn, {
        day: formatDateTime(at, "day"),
        time: clock(at),
      });

/** Every loaded worklist case, by id (names a change's case). */
const selectCaseMap = (state: RootState) => state.worklist.data.cases;

/**
 * One change of the journal: its description, its state and its actions.
 *
 * @param props.item - The change.
 * @param props.known - Its case in the worklist, or `undefined` when not loaded.
 * @param props.strings - Sync copy.
 * @returns The row.
 */
const Entry = ({
  item,
  known,
  strings,
}: {
  item: OutboxItem;
  known: WorklistCase | undefined;
  strings: SyncStrings;
}) => {
  const dispatch = useAppDispatch();
  const [confirming, setConfirming] = useState(false);
  const what = strings.kinds[item.kind] ?? item.kind;
  const subject = known
    ? [known.patientName, known.description].filter(Boolean).join(" · ")
    : item.subject;
  const made = madeOf(item.createdAt, strings);
  const detail =
    item.detail && strings.details[item.kind]
      ? formatUiString(strings.details[item.kind], item.detail)
      : null;
  const meta = [
    detail,
    made,
    item.attempts
      ? formatUiString(strings.attempts, { attempts: item.attempts })
      : null,
  ].filter(Boolean);
  const reason = reasonOf(item, strings.reasons);
  const consequence = isConfirmDiscardKind(item.kind)
    ? strings.consequences[item.kind]
    : undefined;
  const discard = () => dispatch(outboxActions.DISCARD({ seq: item.seq }));
  return (
    <li className={styles.entry} data-state={item.state}>
      <div className={styles.text}>
        <p className={styles.what}>
          {subject ? formatUiString(strings.entry, { what, subject }) : what}
        </p>
        <p className={styles.meta}>{meta.join(" · ")}</p>
        <p className={styles.entryState}>{strings.states[item.state]}</p>
        {reason ? <p className={styles.reason}>{reason}</p> : null}
      </div>
      <div className={styles.actions}>
        {item.state === "failed" ? (
          <Button
            variant={"icon"}
            Icon={LuRotateCw}
            aria-label={strings.retry}
            title={strings.retryOneHint}
            onClick={() => dispatch(outboxActions.RETRY({ seq: item.seq }))}
          />
        ) : null}
        {item.caseId ? (
          <Button
            variant={"icon"}
            Icon={LuFolderOpen}
            aria-label={strings.openCase}
            title={strings.openCase}
            disabled={!known}
            onClick={() =>
              item.caseId
                ? dispatch(worklistActions.OPEN_CASE(item.caseId))
                : undefined
            }
          />
        ) : null}
        <Button
          variant={"icon"}
          Icon={LuTrash2}
          aria-label={strings.discard}
          title={strings.discardHint}
          disabled={item.state === "sending"}
          onClick={() => (consequence ? setConfirming(true) : discard())}
        />
      </div>
      {confirming && consequence ? (
        <div className={styles.confirm} role={"alertdialog"}>
          <p className={styles.confirmTitle}>{strings.confirmTitle}</p>
          <p className={styles.reason}>
            {formatUiString(consequence, { made })}
          </p>
          <div className={styles.confirmActions}>
            <Button
              variant={"ghost"}
              size={"small"}
              onClick={() => setConfirming(false)}
            >
              {strings.keep}
            </Button>
            <Button variant={"danger"} size={"small"} onClick={discard}>
              {strings.discard}
            </Button>
          </div>
        </div>
      ) : null}
    </li>
  );
};

/**
 * @param props.open - Whether the popover shows; once false it fades out before unmounting.
 * @returns The popover while open or leaving, otherwise nothing.
 */
export const SyncCentre = ({ open }: { open: boolean }) => {
  const dispatch = useAppDispatch();
  const strings = useStrings(resolveWorkstationStrings);
  const presence = usePresence<HTMLDivElement>(open);
  const ref = presence.ref;
  useEffect(() => {
    if (!open) return;
    const close = () => dispatch(workstationActions.SET_SYNC_OPEN(false));
    const onPointer = (event: PointerEvent) => {
      const item = ref.current?.parentElement;
      if (item && !item.contains(event.target as Node)) close();
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") close();
    };
    document.addEventListener("pointerdown", onPointer);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onPointer);
      document.removeEventListener("keydown", onKey);
    };
  }, [dispatch, open, ref]);
  const online = useAppSelector(selectOutboxConnection) === "online";
  const items = useAppSelector(selectOutboxItems);
  const lastSentAt = useAppSelector(selectOutboxLastSentAt);
  const reportSavedAt = useAppSelector(selectReportSavedAt);
  const savedAt = lastSentAt ?? reportSavedAt;
  const failed = items.filter((item) => item.state === "failed");
  const cases = useAppSelector(selectCaseMap);
  if (!presence.mounted) return null;
  return (
    <div
      ref={ref}
      {...presence.exitProps}
      className={styles.syncCentre}
      role={"dialog"}
      aria-label={strings.sync.title}
      data-surface={"sync"}
    >
      <header className={styles.header}>
        <h2 className={styles.title}>{strings.sync.title}</h2>
        <Button
          variant={"icon"}
          Icon={LuX}
          aria-label={strings.sync.close}
          title={strings.sync.close}
          onClick={() => dispatch(workstationActions.SET_SYNC_OPEN(false))}
        />
      </header>
      {items.length === 0 && online ? (
        <p className={styles.state}>
          <LuCircleCheck className={styles.ok} aria-hidden={"true"} />
          <span>
            {strings.sync.allSaved}
            {savedAt ? (
              <span className={`${styles.time} mono`}>
                {formatUiString(strings.sync.savedAt, {
                  time: clock(savedAt),
                })}
              </span>
            ) : null}
          </span>
        </p>
      ) : (
        <>
          {online ? (
            <p className={styles.state} data-failed={failed.length > 0}>
              <LuTriangleAlert className={styles.glyph} aria-hidden={"true"} />
              <span>
                {formatUiString(
                  failed.length ? strings.sync.failed : strings.sync.waiting,
                  { count: failed.length || items.length },
                )}
              </span>
            </p>
          ) : (
            <p className={styles.state}>
              <LuCloudOff className={styles.glyph} aria-hidden={"true"} />
              <span>{strings.sync.offline}</span>
            </p>
          )}
          {items.length ? (
            <ul className={styles.entries}>
              {items.map((item) => (
                <Entry
                  key={item.seq}
                  item={item}
                  known={item.caseId ? cases[item.caseId] : undefined}
                  strings={strings.sync}
                />
              ))}
            </ul>
          ) : null}
          {failed.length ? (
            <div className={styles.footer}>
              <Button
                variant={"secondary"}
                size={"small"}
                title={strings.sync.retryAllHint}
                onClick={() => dispatch(outboxActions.RETRY_ALL())}
              >
                {strings.sync.retryAll}
              </Button>
              {failed.length > 1 ? (
                <Button
                  variant={"ghost"}
                  size={"small"}
                  title={strings.sync.discardRefusedHint}
                  onClick={() => dispatch(outboxActions.DISCARD_REFUSED())}
                >
                  {strings.sync.discardRefused}
                </Button>
              ) : null}
            </div>
          ) : items.length && online ? (
            <div className={styles.footer}>
              <Button
                variant={"secondary"}
                size={"small"}
                title={strings.sync.retryHint}
                onClick={() => dispatch(outboxActions.RETRY_ALL())}
              >
                {strings.sync.retryNow}
              </Button>
            </div>
          ) : null}
        </>
      )}
    </div>
  );
};

export default SyncCentre;
