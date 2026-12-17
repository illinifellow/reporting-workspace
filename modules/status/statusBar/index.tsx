/**
 * The status bar at the bottom of the workstation.
 *
 * Every slot packs to the right edge, in the order `config.yaml` gives them from the most important
 * (rightmost) to the least: the latest status update of the focused pane or open screen (else of
 * any source) with a tone dot that is never its only meaning, every activity running now (a review,
 * an upload, a load: a spinner and what runs, all in flow, oldest first), the report-save segment
 * while a case
 * is open, the host's own segments (`trailing`), the leader hint while a leader sequence runs, the
 * language switch when more than one locale ships, and the hover hint of the control under the
 * pointer. The free space is on the left, after the host's `leading` segment at the left edge (the
 * voice state); a host `backdrop` is drawn behind the whole bar. When narrow, the least important
 * slot clips first.
 */
import { useRef, useState, type CSSProperties, type ReactNode } from "react";
import { Presence, usePresence } from "@/components/presence";
import { Spinner } from "@/components/spinner";
import { HoverHintDisplay, useActiveHoverHint } from "@/components/hoverHint";
import { selectOpenCaseId } from "@/modules/case/selectors";
import { resolveCommandStrings } from "@/modules/command/strings";
import { LanguageSwitch, useStrings } from "@/modules/i18n";
import classNames from "classnames";
import { useReportSaveSegment } from "@/modules/report/components/saveSegment";
import type { StatusActivity } from "@/modules/status/reducer";
import {
  selectActivities,
  selectContextMessage,
  selectLeaderHint,
} from "@/modules/status/selectors";
import { STATUS_CONFIG, type StatusSlot } from "@/modules/status/config";
import {
  activityText,
  messageText,
  resolveStatusStrings,
  type StatusStrings,
} from "@/modules/status/strings";
import styles from "@/modules/status/statusBar/index.module.scss";
import { useAppSelector } from "@/store/hooks";

/** @returns The report-save segment: the report's saving state with its tone dot. */
const ReportSegment = () => {
  const { text, tone } = useReportSaveSegment();
  return (
    <span className={styles.segment} data-segment={"report"}>
      <span className={styles.dot} data-tone={tone} aria-hidden={"true"} />
      <span className={"truncate"}>{text}</span>
    </span>
  );
};

/**
 * What runs now: each activity a spinner and its label (and how far it got, when known), all in
 * flow so the slot widens with them. An activity that ends fades out in place while the others
 * stay; one that starts fades in.
 *
 * @param props.activities - The registry's activities, oldest first.
 * @param props.strings - Status-bar copy.
 * @returns The activities, or null when nothing runs and nothing is leaving.
 */
const Activities = ({
  activities,
  strings,
}: {
  activities: readonly StatusActivity[];
  strings: StatusStrings;
}) => {
  // Every activity seen since the registry was last empty, so an ended one stays drawn while it
  // fades out; forgotten once nothing runs (the slot itself fades out then).
  const seen = useRef(new Map<string, StatusActivity>());
  const running = new Set(activities.map((activity) => activity.id));
  if (!activities.length) seen.current.clear();
  for (const activity of activities) seen.current.set(activity.id, activity);
  if (!seen.current.size) return null;
  return (
    <span className={styles.activities}>
      {[...seen.current.values()].map((activity) => (
        <Presence<HTMLSpanElement, StatusActivity>
          key={activity.id}
          open={running.has(activity.id)}
          value={activity}
        >
          {({ ref, exitProps }, shown) => {
            const { label, progress } = activityText(shown, strings);
            return (
              <span
                ref={ref}
                className={styles.activity}
                data-activity={shown.id}
                {...exitProps}
              >
                <Spinner className={styles.spinner} />
                <span className={"truncate"}>{label}</span>
                {progress ? (
                  <span className={styles.progress}>{progress}</span>
                ) : null}
              </span>
            );
          }}
        </Presence>
      ))}
    </span>
  );
};

/**
 * One slot of the bar: fades in when its content appears and stays, faded out on the shared exit
 * motion, until that has played once its content is gone (the last content stays drawn meanwhile).
 *
 * @param props.className - The slot's class (a configured slot, or the host's leading segment).
 * @param props.slot - The configured slot's name, written on it for styles and tests.
 * @param props.rank - The configured slot's rank, which orders who shrinks first.
 * @param props.children - Its content; null or absent while the slot is empty.
 * @returns The slot while shown or leaving, nothing otherwise.
 */
const Slot = ({
  className,
  slot,
  rank,
  children,
}: {
  className: string;
  slot?: StatusSlot;
  rank?: number;
  children: ReactNode;
}) => {
  const { mounted, ref, exitProps } = usePresence<HTMLSpanElement>(!!children);
  const lastContent = useRef(children);
  if (children) lastContent.current = children;
  return mounted ? (
    <span
      ref={ref}
      className={className}
      data-slot={slot}
      style={
        rank === undefined
          ? undefined
          : ({ "--statusSlotRank": rank } as CSSProperties)
      }
      {...exitProps}
    >
      {lastContent.current}
    </span>
  ) : null;
};

/** Props of {@link StatusBar}. */
export interface StatusBarProps {
  /** Extra segments at the right end (e.g. the worklist counts). */
  trailing?: ReactNode;
  /** A segment at the left edge, before the free space (e.g. the voice state). */
  leading?: ReactNode;
  /** A layer drawn behind the whole bar (e.g. the listening glow). */
  backdrop?: ReactNode;
}

/**
 * @param props - {@link StatusBarProps}.
 * @returns The status bar.
 */
export const StatusBar = ({ trailing, leading, backdrop }: StatusBarProps) => {
  const strings = useStrings(resolveStatusStrings);
  const commandStrings = useStrings(resolveCommandStrings);
  const message = useAppSelector(selectContextMessage);
  const leaderHint = useAppSelector(selectLeaderHint);
  const activities = useAppSelector(selectActivities);
  const openCaseId = useAppSelector(selectOpenCaseId);
  const shownHint = useActiveHoverHint();
  // Over the report's state a message passes once: when its animation ends it leaves the line, so
  // the slot is as wide as the state again.
  const [passedAt, setPassedAt] = useState<number | null>(null);
  const messageShown = message && !(openCaseId && passedAt === message.at);
  const messageLine = messageShown ? (
    <p
      key={message.at}
      className={classNames(styles.context, openCaseId && styles._transient)}
      role={"status"}
      aria-live={"polite"}
      onAnimationEnd={(event) => {
        if (openCaseId && event.target === event.currentTarget)
          setPassedAt(message.at);
      }}
    >
      <span
        className={styles.dot}
        data-tone={message.tone}
        aria-hidden={"true"}
      />
      <span className={"truncate"}>
        {messageText(message, strings, commandStrings)}
      </span>
    </p>
  ) : null;
  const slots: Readonly<Record<StatusSlot, ReactNode>> = {
    // ONE status line. With a case open the report's state holds it, and a fresh message shows
    // over it for a moment, then fades back to that state; without a case the latest message
    // holds it.
    context: openCaseId ? (
      <span className={styles.stack}>
        <ReportSegment />
        {messageLine}
      </span>
    ) : (
      messageLine
    ),
    // What runs now: always in the bar while it runs, whatever pane has the focus.
    activity: activities.length ? (
      <span role={"status"} aria-live={"polite"} className={styles.segments}>
        <Activities activities={activities} strings={strings} />
      </span>
    ) : null,
    report: null,
    trailing: trailing ? (
      <span className={styles.segments}>{trailing}</span>
    ) : null,
    leader: leaderHint ? (
      <span className={`${styles.leader} mono`}>{leaderHint}</span>
    ) : null,
    language: <LanguageSwitch label={strings.language} />,
    // Mounted all the time so the readout fades in and out instead of blinking.
    hint: <HoverHintDisplay className={styles.hint} hint={shownHint} />,
  };
  return (
    <footer className={styles.statusBar} data-surface={"statusBar"}>
      {backdrop}
      {STATUS_CONFIG.slots.map((slot, rank) => (
        <Slot key={slot} className={styles.slot} slot={slot} rank={rank}>
          {slots[slot]}
        </Slot>
      ))}
      <Slot className={styles.leading}>{leading}</Slot>
    </footer>
  );
};

export default StatusBar;
