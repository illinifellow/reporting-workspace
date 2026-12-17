/**
 * A case's status as a chip: always a word (never colour alone), with a glyph — a dot for
 * Unread, a clock and the `m:ss` left for On hold, a check for Signed.
 */
import classnames from "classnames";
import { LuCheck, LuClock3 } from "react-icons/lu";
import { useStrings } from "@/modules/i18n";
import { formatHoldLeft } from "@/modules/worklist/format";
import { resolveWorklistStrings } from "@/modules/worklist/strings";
import type { CaseStatus } from "@/modules/worklist/types";
import styles from "@/modules/worklist/components/statusChip/index.module.scss";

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
    <span className={classnames(styles.chip, className)} data-status={status}>
      {status === "on_hold" ? (
        <LuClock3 className={styles.glyph} aria-hidden={"true"} />
      ) : status === "signed" ? (
        <LuCheck className={styles.glyph} aria-hidden={"true"} />
      ) : status === "unread" ? (
        <span className={styles.dot} aria-hidden={"true"} />
      ) : null}
      {/* Keyed by status, so a changed status brings its word in on the enter motion. */}
      <span key={status} className={classnames(styles.word, "truncate")}>
        {strings.statuses[status]}
      </span>
      {status === "on_hold" && holdUntil ? (
        <span className={`${styles.countdown} mono`}>
          · {formatHoldLeft(holdUntil, now)}
        </span>
      ) : null}
    </span>
  );
};

export default StatusChip;
