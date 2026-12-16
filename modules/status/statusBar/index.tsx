/**
 * The status bar at the bottom of the workstation.
 *
 * Left: the hover hint of the control under the pointer, else the contextual status — the latest
 * message of the focused pane or open screen, else the latest of any source — with a tone dot
 * that is never its only meaning. Right: the leader hint (mono, while a leader sequence is in
 * progress), the report-save segment (always present while a case is open: the report module's
 * saving state with its tone dot), the host's own
 * segments (`trailing`), and the language switch when more than one locale ships.
 */
import type { ReactNode } from "react";
import { LuInfo } from "react-icons/lu";
import { useShownDwellHint } from "@/components/dwellhint";
import { selectOpenCaseId } from "@/modules/case/selectors";
import { resolveCommandStrings } from "@/modules/command/strings";
import { LanguageSwitch, useStrings } from "@/modules/i18n";
import { useReportSaveSegment } from "@/modules/report/components/saveSegment";
import {
  selectContextMessage,
  selectLeaderHint,
} from "@/modules/status/selectors";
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
}

/**
 * @param props - {@link StatusBarProps}.
 * @returns The status bar.
 */
export const StatusBar = ({ trailing }: StatusBarProps) => {
  const strings = useStrings(resolveStatusStrings);
  const commandStrings = useStrings(resolveCommandStrings);
  const message = useAppSelector(selectContextMessage);
  const leaderHint = useAppSelector(selectLeaderHint);
  const openCaseId = useAppSelector(selectOpenCaseId);
  const shownHint = useShownDwellHint();
  return (
    <footer className={styles.statusBar} data-surface={"statusBar"}>
      <p className={styles.context} role={"status"} aria-live={"polite"}>
        {message ? (
          <>
            <span
              className={styles.dot}
              data-tone={message.tone}
              aria-hidden={"true"}
            />
            <span className={"truncate"}>
              {messageText(message, strings, commandStrings)}
            </span>
          </>
        ) : null}
      </p>
      <p className={styles.hint} aria-live={"polite"}>
        {shownHint ? (
          <>
            <LuInfo className={styles.hintIcon} aria-hidden={"true"} />
            <span className={"truncate"}>{shownHint}</span>
          </>
        ) : null}
      </p>
      <div className={styles.segments}>
        {leaderHint ? (
          <span className={`${styles.leader} mono`}>{leaderHint}</span>
        ) : null}
        {openCaseId ? <ReportSegment /> : null}
        {trailing}
        <LanguageSwitch label={strings.language} />
      </div>
    </footer>
  );
};

export default StatusBar;
