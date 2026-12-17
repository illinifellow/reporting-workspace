/**
 * The welcome screen: the backdrop of the empty canvas, in the style of an editor's start page.
 * It stands in while no case is open, and while a case is open with every pane of it collapsed
 * or closed.
 *
 * A faint wordmark, a greeting by the time of day with the reader's first name, a prompt, and
 * live shortcut rows: each row is the command itself, so pressing it runs the command and its
 * key caps are the reader's current binding. Without a case the prompt asks to pick one, with an
 * arrow towards the worklist (drawn only while the worklist pane is on screen, on the side it is
 * on); with a case open it names the case and the rows bring its panes back. When the address
 * named a case that is not the reader's, it says so calmly instead, with the way back to the
 * worklist and the first unread case.
 */
import { LuArrowLeft, LuArrowRight, LuFileSearch } from "react-icons/lu";
import classNames from "classnames";
import { Brandmark } from "@/components/brandmark";
import { Wordmark } from "@/components/wordmark";
import { KeyCaps } from "@/components/keycaps";
import { findCommand } from "@/modules/command/catalog";
import { useCommand } from "@/modules/command/useCommand";
import { formatUiString, useStrings } from "@/modules/i18n";
import type { Rect } from "@/modules/dock/types";
import {
  selectMissingCaseId,
  selectOpenCaseId,
} from "@/modules/case/selectors";
import { selectCaseInfo } from "@/modules/patient/selectors";
import type { CaseInfo } from "@/modules/patient/types";
import { selectProfile } from "@/modules/user/selectors";
import { resolveWorkstationStrings } from "@/modules/workstation/strings";
import styles from "@/modules/workstation/components/welcome/index.module.scss";
import { useAppSelector } from "@/store/hooks";
import { WORKSTATION_CONFIG } from "@/modules/workstation/config";

/** Commands listed on the welcome screen while no case is open, in order. */
export const WELCOME_COMMANDS: readonly string[] =
  WORKSTATION_CONFIG.welcomeCommands;

/** Commands listed on the welcome screen while a case is open, in order. */
export const WELCOME_CASE_COMMANDS: readonly string[] =
  WORKSTATION_CONFIG.welcomeCaseCommands;

/** Commands listed when the address named a case that is not the reader's, in order. */
export const WELCOME_MISSING_COMMANDS: readonly string[] =
  WORKSTATION_CONFIG.welcomeMissingCommands;

/**
 * What the welcome screen stands for: no case, or an open case whose panes are all out of view.
 * `patient` and `study` are `null` until the case's details are read (or when the read fails).
 */
export type WelcomeState =
  | { kind: "noCase" }
  | { kind: "missing" }
  | { kind: "case"; patient: string | null; study: string | null };

/**
 * The welcome screen's state from the open case and its details.
 *
 * @param openCaseId - The open case's id, or `null`.
 * @param info - The open case's patient and studies, or `undefined` before they are read.
 * @param missingId - The id of an address that named no case of the reader's, or `null`.
 * @returns `case` with the patient's name and the target study's description (each `null` when
 *   unknown or empty) while a case is open; else `missing` when the address named no case of the
 *   reader's; else `noCase`.
 */
export const resolveWelcomeState = (
  openCaseId: string | null,
  info: CaseInfo | undefined,
  missingId: string | null = null,
): WelcomeState =>
  !openCaseId && missingId
    ? { kind: "missing" }
    : openCaseId
      ? {
          kind: "case",
          patient: info?.patient.displayName.trim() || null,
          study: info?.target.description.trim() || null,
        }
      : { kind: "noCase" };

/**
 * The part of the day of a time.
 *
 * @param hour - Local hour, 0–23.
 * @returns `Morning` before noon, `Afternoon` before 18:00, else `Evening`.
 */
export const dayPart = (hour: number): "Morning" | "Afternoon" | "Evening" =>
  hour < 12 ? "Morning" : hour < 18 ? "Afternoon" : "Evening";

/**
 * One shortcut row: the command's title and its keys; pressing it runs the command.
 *
 * @param props.id - Command id.
 * @returns The row, or nothing for a command the catalogue does not hold.
 */
const ShortcutRow = ({ id }: { id: string }) => {
  const view = useCommand(id);
  if (!findCommand(id)) return null;
  return (
    <button
      type={"button"}
      className={styles.row}
      disabled={view.blocked !== null}
      title={view.hint}
      onClick={() => view.invoke("pointer")}
    >
      <span className={"truncate"}>{view.title}</span>
      <KeyCaps keys={view.chordKeys ?? view.leaderKeys ?? []} />
    </button>
  );
};

/** Props of {@link Welcome}. */
export interface WelcomeProps {
  /** Rect of the worklist pane's header, or `null` while it is not on screen; the arrow
   * towards it is drawn only while no case is open. */
  target: Rect | null;
}

/**
 * @param props - {@link WelcomeProps}.
 * @returns The welcome screen.
 */
export const Welcome = ({ target }: WelcomeProps) => {
  const strings = useStrings(resolveWorkstationStrings);
  const profile = useAppSelector(selectProfile);
  const openCaseId = useAppSelector(selectOpenCaseId);
  const info = useAppSelector((state) =>
    openCaseId ? selectCaseInfo(openCaseId)(state) : undefined,
  );
  const missingId = useAppSelector(selectMissingCaseId);
  const state = resolveWelcomeState(openCaseId, info, missingId);
  if (state.kind === "missing")
    return (
      <div
        className={classNames(styles.welcome, styles._missing)}
        data-surface={"welcome"}
        data-state={state.kind}
        role={"status"}
      >
        <Brandmark className={styles.brandmark} />
        <Wordmark className={styles.wordmark} ariaHidden>
          {strings.welcome.wordmark}
        </Wordmark>
        <span className={styles.emblem} aria-hidden={"true"}>
          <LuFileSearch />
        </span>
        <h1 className={styles.greeting}>{strings.welcome.missingTitle}</h1>
        <p className={styles.prompt}>
          <span>{strings.welcome.missingMessage}</span>
        </p>
        <div
          className={styles.rows}
          aria-label={strings.welcome.shortcutsTitle}
        >
          {WELCOME_MISSING_COMMANDS.map((id) => (
            <ShortcutRow key={id} id={id} />
          ))}
        </div>
      </div>
    );
  const prompt =
    state.kind === "noCase"
      ? strings.welcome.prompt
      : state.patient && state.study
        ? formatUiString(strings.welcome.casePrompt, {
            patient: state.patient,
            study: state.study,
          })
        : strings.welcome.casePromptUnnamed;
  const commands =
    state.kind === "noCase" ? WELCOME_COMMANDS : WELCOME_CASE_COMMANDS;
  const firstName = profile?.displayName.split(" ")[0] ?? null;
  const greeting = firstName
    ? formatUiString(
        strings.welcome[`greeting${dayPart(new Date().getHours())}`],
        { name: firstName },
      )
    : null;
  const pointer = state.kind === "noCase" ? target : null;
  const Arrow =
    pointer &&
    typeof window !== "undefined" &&
    pointer.left > window.innerWidth / 2
      ? LuArrowRight
      : LuArrowLeft;
  return (
    <div
      className={styles.welcome}
      data-surface={"welcome"}
      data-state={state.kind}
    >
      <Brandmark className={styles.brandmark} />
      <Wordmark className={styles.wordmark} ariaHidden>
        {strings.welcome.wordmark}
      </Wordmark>
      {greeting ? <h1 className={styles.greeting}>{greeting}</h1> : null}
      <p className={styles.prompt}>
        {pointer ? (
          <Arrow className={styles.arrow} aria-hidden={"true"} />
        ) : null}
        <span>{prompt}</span>
      </p>
      <div className={styles.rows} aria-label={strings.welcome.shortcutsTitle}>
        {commands.map((id) => (
          <ShortcutRow key={id} id={id} />
        ))}
      </div>
    </div>
  );
};

export default Welcome;
