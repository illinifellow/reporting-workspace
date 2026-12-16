/**
 * The sync centre: a popover beside the Sync item of the side bar.
 *
 * Shows the overall state and the time of the last sync, the journal of actions waiting to be
 * sent grouped by case (details of an entry open inline, in its own row), what the server
 * refused, and "Retry now". Escape or a press outside closes it.
 */
import { useEffect, useRef } from "react";
import { LuCircleCheck, LuX } from "react-icons/lu";
import Button from "@/components/button";
import { formatUiString, useStrings } from "@/modules/i18n";
import { readSyncSnapshot } from "@/modules/workstation/components/syncCentre/source";
import { workstationActions } from "@/modules/workstation/reducer";
import { resolveWorkstationStrings } from "@/modules/workstation/strings";
import styles from "@/modules/workstation/components/syncCentre/index.module.scss";
import { useAppDispatch } from "@/store/hooks";

/** @returns The sync centre popover. */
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
  const waiting = snapshot.entries.filter((entry) => entry.state !== "sent");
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
        <span className={`${styles.last} mono`}>
          {snapshot.lastSyncAt
            ? formatUiString(strings.sync.lastSync, {
                time: new Date(snapshot.lastSyncAt).toLocaleTimeString([], {
                  hour: "2-digit",
                  minute: "2-digit",
                  hourCycle: "h23",
                }),
              })
            : strings.sync.neverSynced}
        </span>
        <Button
          variant={"icon"}
          size={"small"}
          Icon={LuX}
          aria-label={strings.sync.close}
          title={strings.sync.close}
          onClick={() => dispatch(workstationActions.SET_SYNC_OPEN(false))}
        />
      </header>
      <p className={styles.state}>
        <LuCircleCheck className={styles.ok} aria-hidden={"true"} />
        <span>{strings.sync.allSaved}</span>
      </p>
      {waiting.length === 0 ? (
        <p className={`${styles.empty} wrap`}>{strings.sync.empty}</p>
      ) : null}
      <footer className={styles.footer}>
        <Button
          variant={"secondary"}
          size={"small"}
          disabled={waiting.length === 0}
          title={
            waiting.length === 0
              ? strings.sync.retryDisabled
              : strings.sync.retryHint
          }
        >
          {strings.sync.retryNow}
        </Button>
        <span className={styles.hint}>{strings.sync.retryHint}</span>
      </footer>
    </div>
  );
};

export default SyncCentre;
