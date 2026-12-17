/**
 * A case's status as a {@link Chip}: always a word (never colour alone), with a glyph — a dot for
 * Unread, a clock and the `m:ss` left for On hold, a check for Signed — and a tone per status
 * (Unread the accent, Draft and On hold the warning, Signed the positive green, the rest neutral).
 */
import classnames from "classnames";
import { LuCheck, LuClock3 } from "react-icons/lu";
import { Chip, type ChipTone } from "@/components/chip";
import { useStrings } from "@/modules/i18n";
import { formatHoldLeft } from "@/modules/worklist/format";
import { resolveWorklistStrings } from "@/modules/worklist/strings";
import type { CaseStatus } from "@/modules/worklist/types";
import styles from "@/modules/worklist/components/statusChip/index.module.scss";

/** The chip tone of each status; a status absent here is neutral. */
const STATUS_TONES: Partial<Record<CaseStatus, ChipTone>> = {
  unread: "accent",
  draft: "warn",
  on_hold: "warn",
  signed: "success",
};

/** Props of {@link StatusChip}. */
export interface StatusChipProps {
  status: CaseStatus;
  /** End of the hold, for the countdown. */
  holdUntil?: string | null;
  /** Now, ms (the caller ticks it while a hold runs). */
  now: number;
  className?: string;
}

/**
 * @param props - {@link StatusChipProps}.
 * @returns The chip.
 */
export const StatusChip = ({
  status,
  holdUntil,
  now,
  className,
}: StatusChipProps) => {
  const strings = useStrings(resolveWorklistStrings);
  return (
    <Chip
      className={classnames(styles.status, className)}
      tone={STATUS_TONES[status] ?? "neutral"}
      data-status={status}
      glyph={
        status === "on_hold" ? (
          <LuClock3 key={status} className={styles.enter} />
        ) : status === "signed" ? (
          <LuCheck key={status} className={styles.enter} />
        ) : status === "unread" ? (
          <span key={status} className={classnames(styles.dot, styles.enter)} />
        ) : null
      }
      trailing={
        status === "on_hold" && holdUntil ? (
          <span className={styles.enter}>
            · {formatHoldLeft(holdUntil, now)}
          </span>
        ) : null
      }
    >
      {/* Keyed by status, so a changed status brings its word in on the enter motion. */}
      <span key={status} className={styles.enter}>
        {strings.statuses[status]}
      </span>
    </Chip>
  );
};

export default StatusChip;
