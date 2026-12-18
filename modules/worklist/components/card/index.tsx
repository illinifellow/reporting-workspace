/**
 * One case as a card, the worklist's form in a narrow pane: the case's head ({@link CaseHead}:
 * name, age and sex, the exam, the value chips), then the status chip (a hold counts down in it),
 * how long the case has waited in the queue (for the statuses of `waitingShownFor`) and when the
 * report was last edited (`editedShownFor`). Very narrow cards drop the edit time. The patient
 * sheet under the open card holds only what the card does not show. The patient's name is the
 * button that opens the case; it stretches over the whole card, so the card is one target, and the
 * accession stands above it as a control of its own. {@link CaseCardSketch} is the card's
 * skeleton, line for line.
 */
import classnames from "classnames";
import { forwardRef } from "react";
import { SKELETON_FILL, SkeletonText } from "@/components/skeleton";
import {
  CaseHead,
  CaseHeadSketch,
} from "@/modules/worklist/components/casehead";
import { formatUiString, useStrings } from "@/modules/i18n";
import { StatusChip } from "@/modules/worklist/components/statusChip";
import {
  formatEdited,
  formatExactTime,
  formatWaiting,
} from "@/modules/worklist/format";
import { WORKLIST_CONFIG } from "@/modules/worklist/config";
import { resolveWorklistStrings } from "@/modules/worklist/strings";
import type { WorklistCase } from "@/modules/worklist/types";
import styles from "@/modules/worklist/components/card/index.module.scss";

/** Props of {@link CaseCard}. */
export interface CaseCardProps {
  item: WorklistCase;
  /** Under the keyboard cursor. */
  current: boolean;
  /** The open case. */
  open: boolean;
  /** Now on the server's clock, ms (edited and queue times, the hold countdown). */
  now: number;
  /** Opens (or closes) the case. */
  onOpen: (id: string) => void;
  /** Called with the error when the clipboard refuses the accession. */
  onCopyFailed: (error: unknown) => void;
}

/**
 * @param props - {@link CaseCardProps}.
 * @returns The card; the ref is its open button.
 */
export const CaseCard = forwardRef<HTMLButtonElement, CaseCardProps>(
  function CaseCard({ item, current, open, now, onOpen, onCopyFailed }, ref) {
    const strings = useStrings(resolveWorklistStrings);
    const waiting = WORKLIST_CONFIG.waitingShownFor.includes(item.status);
    const edited = WORKLIST_CONFIG.editedShownFor.includes(item.status);
    return (
      <div
        className={classnames(styles.card, {
          [styles._current]: current,
          [styles._open]: open,
        })}
        data-case={item.id}
        data-current={current || undefined}
      >
        <CaseHead
          item={item}
          onCopyFailed={onCopyFailed}
          renderName={(className, name) => (
            <button
              ref={ref}
              type={"button"}
              className={classnames(className, styles.open)}
              aria-current={open || undefined}
              aria-label={formatUiString(strings.open, { name })}
              onClick={() => onOpen(item.id)}
            >
              {name}
            </button>
          )}
        />
        <div className={styles.bot}>
          <StatusChip
            status={item.status}
            holdUntil={item.holdUntil}
            now={now}
          />
          {waiting ? (
            <span
              className={classnames(styles.time, "truncate")}
              data-hint={formatUiString(strings.receivedAt, {
                time: formatExactTime(item.receivedAt),
              })}
            >
              {formatUiString(strings.inQueue, {
                duration: formatWaiting(item.receivedAt, now, strings),
              })}
            </span>
          ) : null}
          {edited ? (
            <span
              className={classnames(styles.time, styles.edited, "truncate")}
              data-hint={formatExactTime(item.updatedAt)}
            >
              {formatUiString(strings.edited, {
                when: formatEdited(item.updatedAt, now, strings),
              })}
            </span>
          ) : null}
        </div>
      </div>
    );
  },
);

/** Unseen stand-ins for the sketch's words, as wide as a typical value (figure spaces). */
const SKETCH_WORDS = {
  waited: "\u2007\u2007 min",
} as const;

/**
 * Skeleton of a case card, drawn while the list loads, in the state the card arrives in: the name,
 * age and exam as filled runs of text on their own lines, the accession and study date as the real
 * value chips filled (the date in today's format, so its chip is the arriving one's width), and an
 * unread case's status chip and queue time. Every row keeps the card's grid and heights, so the
 * cards land on the sketch.
 *
 * @returns The sketch, hidden from assistive technology.
 */
export const CaseCardSketch = () => {
  const strings = useStrings(resolveWorklistStrings);
  return (
    <div
      className={classnames(styles.card, styles._sketch)}
      aria-hidden={"true"}
    >
      <CaseHeadSketch />
      <div className={styles.bot}>
        <StatusChip
          status={"unread"}
          holdUntil={null}
          now={0}
          className={SKELETON_FILL}
        />
        <span className={styles.time}>
          <SkeletonText>
            {formatUiString(strings.inQueue, { duration: SKETCH_WORDS.waited })}
          </SkeletonText>
        </span>
      </div>
    </div>
  );
};
