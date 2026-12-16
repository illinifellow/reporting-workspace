/**
 * The sync centre: a popover beside the Sync item of the side bar, reading the outbound journal
 * (`modules/outbox`), in one of three states.
 * - Saved: one line, "Everything is saved", with the time the last change reached the server.
 * - Waiting or failing: one summary line, then every change in the journal in sending order — what
 *   it is, its case, its state — each opening in place to when it was made, how many times it was
 *   tried, why the server did not take it and "Discard"; "Retry now" sends every waiting and
 *   refused change again at once.
 * - Offline: one line saying the changes are kept on this computer, and the list.
 * Escape or a press outside closes it.
 */
import { useEffect } from "react";
import {
  LuCircleCheck,
  LuCloudOff,
  LuTriangleAlert,
  LuX,
} from "react-icons/lu";
import Button from "@/components/button";
import { usePresence } from "@/components/presence";
import { formatUiString, useStrings } from "@/modules/i18n";
import {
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
              {items.map((item) => {
                const reason = reasonOf(item, strings.sync.reasons);
                const what = strings.sync.kinds[item.kind] ?? item.kind;
                return (
                  <li key={item.seq}>
                    <details className={styles.entry} data-state={item.state}>
                      <summary>
                        <span className={"truncate"}>
                          {item.subject
                            ? formatUiString(strings.sync.entry, {
                                what,
                                subject: item.subject,
                              })
                            : what}
                        </span>
                        <span className={styles.entryState}>
                          {strings.sync.states[item.state]}
                        </span>
                      </summary>
                      <p className={`${styles.meta} mono`}>
                        {formatUiString(strings.sync.entryMeta, {
                          time: clock(item.createdAt),
                          attempts: item.attempts,
                        })}
                      </p>
                      {reason ? (
                        <p className={styles.reason}>{reason}</p>
                      ) : null}
                      {item.state === "sending" ? null : (
                        <Button
                          variant={"ghost"}
                          size={"small"}
                          title={strings.sync.discardHint}
                          onClick={() =>
                            dispatch(outboxActions.DISCARD({ seq: item.seq }))
                          }
                        >
                          {strings.sync.discard}
                        </Button>
                      )}
                    </details>
                  </li>
                );
              })}
            </ul>
          ) : null}
          {items.length ? (
            <Button
              variant={"secondary"}
              size={"small"}
              className={styles.retry}
              title={strings.sync.retryHint}
              onClick={() => dispatch(outboxActions.RETRY_ALL())}
            >
              {strings.sync.retryNow}
            </Button>
          ) : null}
        </>
      )}
    </div>
  );
};

export default SyncCentre;
