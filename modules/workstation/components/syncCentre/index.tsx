/**
 * The sync centre: a popover beside the Sync item of the side bar, in one of three states.
 * - Saved: one line, "Everything is saved", with the time of the last save.
 * - Waiting or failing: one summary line, the waiting changes (each opens to its reason) and
 *   "Retry now".
 * - Offline: one line saying the changes are kept on this computer.
 * Escape or a press outside closes it.
 */
import { useEffect, useRef, useSyncExternalStore } from "react";
import {
  LuCircleCheck,
  LuCloudOff,
  LuTriangleAlert,
  LuX,
} from "react-icons/lu";
import Button from "@/components/button";
import { formatUiString, useStrings } from "@/modules/i18n";
import {
  readSyncSnapshot,
  type JournalEntry,
} from "@/modules/workstation/components/syncCentre/source";
import { workstationActions } from "@/modules/workstation/reducer";
import { resolveWorkstationStrings } from "@/modules/workstation/strings";
import styles from "@/modules/workstation/components/syncCentre/index.module.scss";
import { selectReportSavedAt } from "@/modules/report/selectors";
import { useAppDispatch, useAppSelector } from "@/store/hooks";

/** States of a change the server did not take. */
const FAILED: readonly JournalEntry["state"][] = ["refused", "conflict"];

/** @param notify - Called when the browser goes on- or offline. @returns The unsubscribe. */
const subscribeOnline = (notify: () => void) => {
  window.addEventListener("online", notify);
  window.addEventListener("offline", notify);
  return () => {
    window.removeEventListener("online", notify);
    window.removeEventListener("offline", notify);
  };
};

/** @param at - Epoch ms. @returns The time as `HH:MM`. */
const clock = (at: number) =>
  new Date(at).toLocaleTimeString([], {
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  });

/** @returns The popover. */
export const SyncCentre = () => {
  const dispatch = useAppDispatch();
  const strings = useStrings(resolveWorkstationStrings);
  const ref = useRef<HTMLDivElement>(null);
  const snapshot = readSyncSnapshot();
  useEffect(() => {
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
  }, [dispatch]);
  const online = useSyncExternalStore(
    subscribeOnline,
    () => navigator.onLine,
    () => true,
  );
  const reportSavedAt = useAppSelector(selectReportSavedAt);
  const savedAt = snapshot.lastSyncAt ?? reportSavedAt;
  const waiting = snapshot.entries.filter((entry) => entry.state !== "sent");
  const failed = waiting.filter((entry) => FAILED.includes(entry.state));
  return (
    <div
      ref={ref}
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
      {!online ? (
        <p className={styles.state}>
          <LuCloudOff className={styles.glyph} aria-hidden={"true"} />
          <span>{strings.sync.offline}</span>
        </p>
      ) : waiting.length === 0 ? (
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
          <p className={styles.state} data-failed={failed.length > 0}>
            <LuTriangleAlert className={styles.glyph} aria-hidden={"true"} />
            <span>
              {formatUiString(
                failed.length ? strings.sync.failed : strings.sync.waiting,
                { count: failed.length || waiting.length },
              )}
            </span>
          </p>
          <ul className={styles.entries}>
            {waiting.map((entry) => (
              <li key={entry.id}>
                <details className={styles.entry}>
                  <summary className={"truncate"}>
                    {entry.caseLabel
                      ? `${entry.caseLabel} · ${entry.label}`
                      : entry.label}
                  </summary>
                  {entry.reason ? (
                    <p className={styles.reason}>{entry.reason}</p>
                  ) : null}
                </details>
              </li>
            ))}
          </ul>
          <Button
            variant={"secondary"}
            size={"small"}
            className={styles.retry}
            title={strings.sync.retryHint}
          >
            {strings.sync.retryNow}
          </Button>
        </>
      )}
    </div>
  );
};

export default SyncCentre;
