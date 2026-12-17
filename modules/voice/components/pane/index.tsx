/**
 * The Voice pane: what the workspace heard, how it understood it and what it did.
 *
 * At the top the current case (the session's title and the case's study) and the session switcher;
 * then the log, kept scrolled to its newest line; at the bottom the composer. The pane lies on the
 * base layer (the dock draws it flush); clickable are only the microphone, the switcher, the
 * "What can I say?" button (which shows the list of what voice understands instead of the log), a
 * question's choices and each step's Show.
 */
import { useEffect, useRef } from "react";
import { Select } from "@/components/select";
import { CommandButton } from "@/modules/command/commandButton";
import { selectOpenCaseId } from "@/modules/case/selectors";
import { formatDateTime } from "@/modules/datetime";
import { formatUiString, useStrings } from "@/modules/i18n";
import { selectCaseById } from "@/modules/worklist/selectors";
import { Composer } from "@/modules/voice/components/composer";
import { VoiceHelp } from "@/modules/voice/components/help";
import { VoiceLog } from "@/modules/voice/components/log";
import styles from "@/modules/voice/components/pane/index.module.scss";
import { voiceActions } from "@/modules/voice/reducer";
import {
  selectVoiceHelpOpen,
  selectVoicePlanning,
  selectVoiceQuestion,
  selectVoiceSession,
  selectVoiceSessions,
} from "@/modules/voice/selectors";
import { resolveVoiceStrings } from "@/modules/voice/strings";
import type { VoiceSession } from "@/modules/voice/types";
import {
  useComposerProps,
  useHelpGroups,
  useLogEntries,
  useLogHandlers,
} from "@/modules/voice/useVoiceView";
import { useAppDispatch, useAppSelector } from "@/store/hooks";

/**
 * A session's name in the switcher: "Today, 14:28", or the full moment on another day.
 *
 * @param session - The session.
 * @param today - The template of a session started today.
 * @returns The name.
 */
const sessionName = (session: VoiceSession, today: string): string =>
  formatDateTime(session.startedAt, "day") === formatDateTime(Date.now(), "day")
    ? formatUiString(today, {
        time: formatDateTime(session.startedAt, "clock"),
      })
    : formatDateTime(session.startedAt, "exact");

/** @returns The Voice pane. */
export const VoicePane = () => {
  const dispatch = useAppDispatch();
  const strings = useStrings(resolveVoiceStrings);
  const session = useAppSelector(selectVoiceSession);
  const sessions = useAppSelector(selectVoiceSessions);
  const question = useAppSelector(selectVoiceQuestion);
  const planning = useAppSelector(selectVoicePlanning);
  const openCase = useAppSelector(
    selectCaseById(useAppSelector(selectOpenCaseId)),
  );
  const entries = useLogEntries();
  const helpOpen = useAppSelector(selectVoiceHelpOpen);
  const helpGroups = useHelpGroups();
  const handlers = useLogHandlers();
  const composer = useComposerProps();
  const scroller = useRef<HTMLDivElement>(null);
  const shown = [
    ...(session && !sessions.some((each) => each.id === session.id)
      ? [session]
      : []),
    ...sessions,
  ];
  // The newest line stays in view as phrases and steps arrive.
  useEffect(() => {
    const element = scroller.current;
    if (element) element.scrollTop = element.scrollHeight;
  }, [entries, question, planning]);
  return (
    <section className={styles.pane}>
      <header className={styles.header}>
        <div className={styles.case}>
          <p className={`${styles.title} truncate`}>
            {session?.title ?? openCase?.patientName ?? strings.session.noCase}
          </p>
          {openCase ? (
            <p className={`${styles.study} truncate`}>{openCase.description}</p>
          ) : null}
        </div>
        {shown.length ? (
          <Select
            className={styles.sessions}
            label={strings.session.pick}
            value={session?.id ?? null}
            options={shown.map((each) => ({
              value: each.id,
              label: sessionName(each, strings.session.today),
            }))}
            onChange={(id) => {
              if (id !== session?.id)
                dispatch(voiceActions.GET_SESSION({ id }));
            }}
          />
        ) : null}
        <CommandButton id={"voice.help"} size={"small"} active={helpOpen} />
      </header>
      <div ref={scroller} className={styles.scroller}>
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
            busy={planning ? strings.planning : null}
            showLabel={strings.show}
            hideLabel={strings.hide}
            onToggle={handlers.onToggle}
            onAnswer={handlers.onAnswer}
          />
        )}
      </div>
      <Composer {...composer} />
    </section>
  );
};

export default VoicePane;
