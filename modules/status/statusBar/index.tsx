/**
 * The status bar at the bottom of the workstation.
 *
 * On the LEFT, ONE status slot: the host's `leading` segment (the voice state) while the host gives
 * one, which then stands alone; otherwise the status line holding the freshest thing: while anything runs, the activity started or updated last, with a
 * spinner; else what just happened (the last activity's outcome, or the latest message of the
 * focused pane or open screen, else of any source, with a tone dot that is never its only meaning),
 * for a moment while a case is open; else changes waiting offline; else the report's saving state.
 * On the RIGHT, from the edge leftwards in the order `config.yaml` gives: one run of text joined by
 * " · " (the host's `trailing` segments, cases signed today and their median read time, the hold
 * countdown), the leader hint, the language switch and the hover hint of the control under the
 * pointer. A host `backdrop` is drawn behind the whole bar. When narrow, the right side folds the
 * least important first and the status line truncates last.
 *
 * The bar is one line of text in flow: a slot that empties leaves the line at once and the line
 * reflows in the same frame; only what appears fades in. Nothing keeps the width of what left.
 */
import { useEffect, useState, type ReactNode } from "react";
import { Spinner } from "@/components/spinner";
import { HoverHintDisplay, useActiveHoverHint } from "@/components/hoverHint";
import { selectOpenCaseId } from "@/modules/case/selectors";
import { resolveCommandStrings } from "@/modules/command/strings";
import { formatUiString, LanguageSwitch, useStrings } from "@/modules/i18n";
import { useReportSaveSegment } from "@/modules/report/components/saveSegment";
import { HoldLeft, TodayWork } from "@/modules/status/statusBar/glance";
import {
  selectOutboxConnection,
  selectOutboxCounts,
} from "@/modules/outbox/selectors";
import {
  selectContextMessage,
  selectFreshestActivity,
  selectLeaderHint,
} from "@/modules/status/selectors";
import { STATUS_CONFIG, type StatusSlot } from "@/modules/status/config";
import {
  activityText,
  messageText,
  resolveStatusStrings,
} from "@/modules/status/strings";
import styles from "@/modules/status/statusBar/index.module.scss";
import { useAppSelector } from "@/store/hooks";

/**
 * One piece of the status line: a tone dot or a spinner, then its text. Keyed by what it says, so
 * a new text replaces the old in the same frame and only the new one fades in.
 *
 * @param props.glyph - The dot or spinner before the text.
 * @param props.text - The text.
 * @param props.after - Text after it (an activity's progress); none by default.
 * @param props.activity - The activity's id, written on it for tests; none for a message.
 * @returns The piece.
 */
const Line = ({
  glyph,
  text,
  after,
  activity,
}: {
  glyph: ReactNode;
  text: string;
  after?: string | null;
  activity?: string;
}) => (
  <span
    className={styles.context}
    role={"status"}
    aria-live={"polite"}
    data-activity={activity}
  >
    {glyph}
    <span className={"truncate"}>{text}</span>
    {after ? <span className={styles.progress}>{after}</span> : null}
  </span>
);

/** @returns The report-save state as a status line: its tone dot and its text. */
const ReportLine = () => {
  const { text, tone } = useReportSaveSegment();
  return (
    <Line
      key={text}
      glyph={
        <span className={styles.dot} data-tone={tone} aria-hidden={"true"} />
      }
      text={text}
    />
  );
};

/**
 * Whether a message still counts as just happened: true for `messageHoldMs` after it was posted,
 * then false (a timer flips it, so the line changes when the time is up).
 *
 * @param at - When the message was posted, or `null` for none.
 * @returns Whether it is fresh.
 */
const useFresh = (at: number | null): boolean => {
  const [expiredAt, setExpiredAt] = useState<number | null>(null);
  useEffect(() => {
    if (at === null) return;
    const left = at + STATUS_CONFIG.messageHoldMs - Date.now();
    const timer = window.setTimeout(() => setExpiredAt(at), Math.max(0, left));
    return () => window.clearTimeout(timer);
  }, [at]);
  return at !== null && expiredAt !== at;
};

/**
 * One slot of the bar: in the line while it has content, out of it the moment it has none (the
 * line reflows at once); it fades in when it appears.
 *
 * @param props.className - The slot's class (a configured slot, or the host's leading segment).
 * @param props.slot - The configured slot's name, written on it for styles and tests.
 * @param props.children - Its content; null or absent while the slot is empty.
 * @returns The slot, or nothing while it is empty.
 */
const Slot = ({
  className,
  slot,
  children,
}: {
  className: string;
  slot?: StatusSlot | "context";
  children: ReactNode;
}) =>
  children ? (
    <span className={className} data-slot={slot}>
      {children}
    </span>
  ) : null;

/** Props of {@link StatusBar}. */
export interface StatusBarProps {
  /** Extra segments at the right end (e.g. the worklist counts). */
  trailing?: ReactNode;
  /**
   * A segment at the left edge (e.g. the voice state). While given (not `null`), it takes the one
   * status slot and the status line is not drawn, so two statuses never stand side by side.
   */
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
  const activity = useAppSelector(selectFreshestActivity);
  const openCaseId = useAppSelector(selectOpenCaseId);
  const shownHint = useActiveHoverHint();
  const messageFresh = useFresh(message?.at ?? null);
  const connection = useAppSelector(selectOutboxConnection);
  const journal = useAppSelector(selectOutboxCounts);
  // ONE status line, the freshest thing: what runs now (the activity started or updated last);
  // else what just happened, for a moment while a case is open (then the report's saving state)
  // and until the next message without one.
  let line: ReactNode = null;
  if (activity) {
    const { label, progress } = activityText(activity, strings);
    line = (
      <Line
        key={`activity.${activity.id}.${activity.key}`}
        glyph={<Spinner className={styles.spinner} />}
        text={label}
        after={progress}
        activity={activity.id}
      />
    );
  } else if (message && (messageFresh || !openCaseId))
    line = (
      <Line
        key={`message.${message.at}`}
        glyph={
          <span
            className={styles.dot}
            data-tone={message.tone}
            aria-hidden={"true"}
          />
        }
        text={messageText(message, strings, commandStrings)}
      />
    );
  else if (connection === "offline" && journal.total > 0)
    line = (
      <Line
        key={"offline"}
        glyph={
          <span
            className={styles.dot}
            data-tone={"warn"}
            aria-hidden={"true"}
          />
        }
        text={formatUiString(strings.messages.offlineWaiting, {
          count: journal.total,
        })}
      />
    );
  else if (openCaseId) line = <ReportLine key={"report"} />;
  const slots: Readonly<Record<StatusSlot, ReactNode>> = {
    // One run of text: the counts, today's work, the hold, joined by " · " (the stylesheet draws
    // the separators, so a fragment with nothing to say leaves no stray one).
    glance: (
      <span className={styles.glance}>
        <span className={styles.fragment} data-fragment={"counts"}>
          {trailing}
        </span>
        <TodayWork />
        {openCaseId ? <HoldLeft /> : null}
      </span>
    ),
    leader: leaderHint ? (
      <span className={`${styles.leader} mono`}>{leaderHint}</span>
    ) : null,
    language: <LanguageSwitch label={strings.language} />,
    hint: <HoverHintDisplay className={styles.hint} hint={shownHint} />,
  };
  return (
    <footer className={styles.statusBar} data-surface={"statusBar"}>
      {backdrop}
      {STATUS_CONFIG.slots.map((slot) => (
        <Slot key={slot} className={styles.slot} slot={slot}>
          {slots[slot]}
        </Slot>
      ))}
      {/* The left side: the host's segment at the edge, then the status line, which takes the
          free space and truncates last. */}
      <span className={styles.left}>
        <Slot className={styles.leading}>{leading}</Slot>
        <Slot className={styles.status} slot={"context"}>
          {leading ? null : line}
        </Slot>
      </span>
    </footer>
  );
};

export default StatusBar;
