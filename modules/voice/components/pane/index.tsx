/**
 * The Voice pane: what the workspace heard, how it understood it and what it did.
 *
 * At the top the active session: the open case (its patient and study), or "General" with no case
 * open; sessions switch with the case by themselves. Then the log (its latest phrases; scrolling to
 * its top reads the ones said before, under a small loading line), kept scrolled to its newest line; at the bottom the composer. The pane lies on the
 * base layer (the dock draws it flush); clickable are only the microphone, the
 * "?" at the end of the composer's hint line (which shows the list of what voice understands instead of the log), a
 * question's choices and each step's Show.
 */
import { Presence } from "@/components/presence";
import { useLayoutEffect, useRef } from "react";
import { selectOpenCaseId } from "@/modules/case/selectors";
import { useStrings } from "@/modules/i18n";
import { selectCaseById } from "@/modules/worklist/selectors";
import { Composer } from "@/modules/voice/components/composer";
import { HelpButton } from "@/modules/voice/components/helpbutton";
import { VoiceHelp } from "@/modules/voice/components/help";
import { VoiceLog } from "@/modules/voice/components/log";
import styles from "@/modules/voice/components/pane/index.module.scss";
import { voiceActions } from "@/modules/voice/reducer";
import {
  selectPlateHome,
  selectVoiceHelpOpen,
  selectVoiceHasMore,
  selectVoiceOlderLoading,
  selectVoiceQuestion,
  selectVoiceSession,
} from "@/modules/voice/selectors";
import { VOICE_CONFIG } from "@/modules/voice/config";
import { resolveVoiceStrings } from "@/modules/voice/strings";
import {
  useComposerProps,
  useHelpGroups,
  useLogEntries,
  usePlanningLine,
  useLogHandlers,
} from "@/modules/voice/useVoiceView";
import { useAppDispatch, useAppSelector } from "@/store/hooks";

/** @returns The Voice pane. */
export const VoicePane = () => {
  const dispatch = useAppDispatch();
  const strings = useStrings(resolveVoiceStrings);
  const session = useAppSelector(selectVoiceSession);
  const home = useAppSelector(selectPlateHome);
  const question = useAppSelector(selectVoiceQuestion);
  const planning = usePlanningLine();
  const openCase = useAppSelector(
    selectCaseById(useAppSelector(selectOpenCaseId)),
  );
  const entries = useLogEntries();
  const helpOpen = useAppSelector(selectVoiceHelpOpen);
  const helpGroups = useHelpGroups();
  const handlers = useLogHandlers();
  const composer = useComposerProps();
  const hasMore = useAppSelector(selectVoiceHasMore);
  const olderLoading = useAppSelector(selectVoiceOlderLoading);
  const scroller = useRef<HTMLDivElement>(null);
  // While earlier phrases are read and put in front, the reader's distance from the log's bottom
  // is kept, so the lines in view stay where they are.
  const fromBottom = useRef<number | null>(null);
  // The newest line stays in view as phrases and steps arrive.
  useLayoutEffect(() => {
    const element = scroller.current;
    if (!element) return;
    if (fromBottom.current === null) {
      element.scrollTop = element.scrollHeight;
      return;
    }
    if (olderLoading) return;
    element.scrollTop = element.scrollHeight - fromBottom.current;
    fromBottom.current = null;
  }, [entries, question, planning, olderLoading]);
  // Reaching the top of the log reads the phrases said before it.
  const onScroll = () => {
    const element = scroller.current;
    if (
      !element ||
      helpOpen ||
      !hasMore ||
      olderLoading ||
      element.scrollTop > VOICE_CONFIG.olderEdgePx
    )
      return;
    fromBottom.current = element.scrollHeight - element.scrollTop;
    dispatch(voiceActions.GET_OLDER());
  };
  return (
    <section className={styles.pane}>
      <header className={styles.header}>
        <div className={styles.case}>
          <p className={`${styles.title} truncate`}>
            {openCase
              ? (session?.title ?? openCase.patientName)
              : strings.session.general}
          </p>
          {openCase ? (
            <p className={`${styles.study} truncate`}>{openCase.description}</p>
          ) : null}
        </div>
      </header>
      <div ref={scroller} className={styles.scroller} onScroll={onScroll}>
        <Presence<HTMLParagraphElement> open={olderLoading && !helpOpen}>
          {({ ref, exitProps }) => (
            <p ref={ref} {...exitProps} className={styles.older}>
              {strings.older}
            </p>
          )}
        </Presence>
        {helpOpen ? (
          <VoiceHelp
            title={strings.help.title}
            lead={strings.help.lead}
            groups={helpGroups}
          />
        ) : (
          <VoiceLog
            entries={entries}
            question={
              question
                ? {
                    title: question.confirm
                      ? strings.confirm.title
                      : strings.questionTitle,
                    time:
                      entries.find((entry) => entry.id === question.utteranceId)
                        ?.meta[1] ?? "",
                    text: question.text || strings.question,
                    choices: question.choices.map((choice) => choice.label),
                    hint: question.confirm
                      ? strings.confirm.hint
                      : strings.questionHint,
                  }
                : null
            }
            busy={planning}
            showLabel={strings.show}
            hideLabel={strings.hide}
            copyLabel={strings.copyDetail}
            onToggle={handlers.onToggle}
            onAction={handlers.onAction}
            onAnswer={handlers.onAnswer}
          />
        )}
      </div>
      <Composer
        {...composer}
        hintAction={<HelpButton />}
        className={home === "pane" ? styles.composer : undefined}
      />
    </section>
  );
};

export default VoicePane;
