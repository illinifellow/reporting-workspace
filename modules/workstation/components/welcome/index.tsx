/**
 * The welcome screen: the backdrop of the empty canvas while no case is open, in the style of
 * an editor's start page.
 *
 * A faint wordmark, a greeting by the time of day with the reader's first name, a prompt with
 * an arrow towards the worklist (drawn only while the worklist pane is on screen, on the side it
 * is on), the workload chips the host supplies, and live shortcut rows: each row is the command
 * itself, so pressing it runs the command and its key caps are the reader's current binding.
 */
import { LuArrowLeft, LuArrowRight } from "react-icons/lu";
import type { ReactNode } from "react";
import { KeyBadge } from "@/components/keyBadge";
import { findCommand } from "@/modules/command/catalog";
import { useCommand } from "@/modules/command/useCommand";
import { formatUiString, useStrings } from "@/modules/i18n";
import type { Rect } from "@/modules/dock/types";
import { selectProfile } from "@/modules/user/selectors";
import { resolveWorkstationStrings } from "@/modules/workstation/strings";
import styles from "@/modules/workstation/components/welcome/index.module.scss";
import { useAppSelector } from "@/store/hooks";

/** Commands listed on the welcome screen, in order. */
export const WELCOME_COMMANDS: readonly string[] = [
  "commands.palette",
  "worklist.openFirstUnread",
  "dock.resetLayout",
];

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
      <KeyBadge keys={view.chordKeys ?? view.leaderKeys ?? []} />
    </button>
  );
};

/** Props of {@link Welcome}. */
export interface WelcomeProps {
  /** Rect of the worklist pane's header, or `null` while it is not on screen. */
  target: Rect | null;
  /** Workload chips, when the worklist has them. */
  workload?: ReactNode;
}

/**
 * @param props - {@link WelcomeProps}.
 * @returns The welcome screen.
 */
export const Welcome = ({ target, workload }: WelcomeProps) => {
  const strings = useStrings(resolveWorkstationStrings);
  const profile = useAppSelector(selectProfile);
  const firstName = profile?.displayName.split(" ")[0] ?? null;
  const greeting = firstName
    ? formatUiString(
        strings.welcome[`greeting${dayPart(new Date().getHours())}`],
        { name: firstName },
      )
    : null;
  const Arrow =
    target &&
    typeof window !== "undefined" &&
    target.left > window.innerWidth / 2
      ? LuArrowRight
      : LuArrowLeft;
  return (
    <div className={styles.welcome} data-surface={"welcome"}>
      <p className={styles.wordmark} aria-hidden={"true"}>
        {strings.welcome.wordmark}
      </p>
      {greeting ? <h1 className={styles.greeting}>{greeting}</h1> : null}
      <p className={styles.prompt}>
        {target ? (
          <Arrow className={styles.arrow} aria-hidden={"true"} />
        ) : null}
        <span>{strings.welcome.prompt}</span>
      </p>
      {workload ? <div className={styles.workload}>{workload}</div> : null}
      <div className={styles.rows} aria-label={strings.welcome.shortcutsTitle}>
        {WELCOME_COMMANDS.map((id) => (
          <ShortcutRow key={id} id={id} />
        ))}
      </div>
    </div>
  );
};

export default Welcome;
