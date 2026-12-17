/**
 * The status bar at the bottom of the workstation.
 *
 * Every slot packs to the right edge, in the order `config.yaml` gives them from the most important
 * (rightmost) to the least: the latest status update of the focused pane or open screen (else of
 * any source) with a tone dot that is never its only meaning, the report-save segment while a case
 * is open, the host's own segments (`trailing`), the leader hint while a leader sequence runs, the
 * language switch when more than one locale ships, and the hover hint of the control under the
 * pointer. The free space is on the left, after the host's `leading` segment at the left edge (the
 * voice state); a host `backdrop` is drawn behind the whole bar. When narrow, the least important
 * slot clips first.
 */
import type { CSSProperties, ReactNode } from "react";
import { HoverHintDisplay, useActiveHoverHint } from "@/components/hoverHint";
import { selectOpenCaseId } from "@/modules/case/selectors";
import { resolveCommandStrings } from "@/modules/command/strings";
import { LanguageSwitch, useStrings } from "@/modules/i18n";
import classNames from "classnames";
import { useReportSaveSegment } from "@/modules/report/components/saveSegment";
import {
  selectContextMessage,
  selectLeaderHint,
} from "@/modules/status/selectors";
import { STATUS_CONFIG, type StatusSlot } from "@/modules/status/config";
import { messageText, resolveStatusStrings } from "@/modules/status/strings";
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
  const openCaseId = useAppSelector(selectOpenCaseId);
  const shownHint = useActiveHoverHint();
  const messageLine = message ? (
    <p
      key={message.at}
      className={classNames(styles.context, openCaseId && styles._transient)}
      role={"status"}
      aria-live={"polite"}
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
      {STATUS_CONFIG.slots.map((slot, rank) =>
        slots[slot] ? (
          <span
            key={slot}
            className={styles.slot}
            data-slot={slot}
            style={{ "--statusSlotRank": rank } as CSSProperties}
          >
            {slots[slot]}
          </span>
        ) : null,
      )}
      {leading ? <span className={styles.leading}>{leading}</span> : null}
    </footer>
  );
};

export default StatusBar;
