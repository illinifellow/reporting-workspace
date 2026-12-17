/**
 * One case as a card, the worklist's form in a narrow pane, line by line:
 * - the patient's name, then their age and sex, quieter;
 * - the study: region and description, the region left out when the description names it;
 * - value chips, in the order a case is named by: the accession (copied on a press), the study
 *   date, and the number of priors (absent without priors; the latest one's date in its hint);
 * - the status chip (a hold counts down in it), how long the case has waited in the queue (for the
 *   statuses of `waitingShownFor`) and when the report was last edited (`editedShownFor`).
 * Codes and dates sit in monospace chips; everything else is text. A chip that does not fit whole
 * leaves the row (the priors first, then the date); the accession alone ends in an ellipsis when
 * even it does not fit. Very narrow cards drop the edit time. The patient sheet under the open card holds only what the
 * card does not show. The patient's name is the button that opens the case; it stretches over the
 * whole card, so the card is one target, and the accession stands above it as a control of its
 * own. {@link CaseCardSketch} is the card's skeleton, line for line.
 */
import classnames from "classnames";
import { forwardRef } from "react";
import { Copy2Clipboard } from "@/components/copy2clipboard";
import { writeTextToClipboard } from "@/modules/clipboard";
import { SKELETON_FILL, SkeletonText } from "@/components/skeleton";
import { formatUiString, useStrings } from "@/modules/i18n";
import { InfoChip } from "@/components/infoChip";
import { HiHashtag } from "react-icons/hi2";
import { LuHistory } from "react-icons/lu";
import { SexMark } from "@/components/sexmark";
import { StatusChip } from "@/modules/worklist/components/statusChip";
import {
  formatEdited,
  formatExactTime,
  formatPriors,
  formatPriorsSummary,
  formatStudyDate,
  formatStudyLine,
  formatWaiting,
  readableDescription,
} from "@/modules/worklist/format";
import { formatAge } from "@/modules/patient/format";
import { resolvePatientStrings } from "@/modules/patient/strings";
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
    const study = formatStudyLine(
      strings.regions[item.region],
      readableDescription(item.description),
    );
    const patientStrings = useStrings(resolvePatientStrings);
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
        <div className={styles.top}>
          <button
            ref={ref}
            type={"button"}
            className={classnames(styles.name, "truncate")}
            aria-current={open || undefined}
            aria-label={formatUiString(strings.open, {
              name: item.patientName,
            })}
            onClick={() => onOpen(item.id)}
          >
            {item.patientName}
          </button>
          <span className={styles.demo}>
            {formatAge(item.ageYears, patientStrings)}
            <SexMark sex={item.sex} />
          </span>
        </div>
        <span
          className={classnames(styles.exam, "truncate")}
          data-hint={study}
          data-hint-clipped={""}
        >
          {study}
        </span>
        <div className={styles.caseinfo}>
          <InfoChip
            className={styles.chipAccession}
            glyph={<HiHashtag aria-hidden={"true"} />}
          >
            <Copy2Clipboard
              text={item.accession}
              copyAriaLabel={formatUiString(strings.copyAccession, {
                accession: item.accession,
              })}
              writeToClipboard={writeTextToClipboard}
              onCopyFailed={onCopyFailed}
            />
          </InfoChip>
          <InfoChip
            className={styles.chipDate}
            data-hint={formatUiString(strings.scanned, {
              date: formatStudyDate(item.studyDate, true),
            })}
          >
            {formatStudyDate(item.studyDate)}
          </InfoChip>
          {item.priorsCount > 0 ? (
            <InfoChip
              className={styles.chipPriors}
              glyph={<LuHistory aria-hidden={"true"} />}
              data-hint={formatPriorsSummary(
                item.priorsCount,
                item.lastPriorDate,
                strings,
              )}
            >
              {formatPriors(item.priorsCount, strings)}
            </InfoChip>
          ) : null}
        </div>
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
  name: "\u2007".repeat(16),
  demo: "\u2007".repeat(5),
  exam: "\u2007".repeat(30),
  accession: "\u2007".repeat(12),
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
      <div className={styles.top}>
        <span className={styles.name}>
          <SkeletonText>{SKETCH_WORDS.name}</SkeletonText>
        </span>
        <span className={styles.demo}>
          <SkeletonText>{SKETCH_WORDS.demo}</SkeletonText>
        </span>
      </div>
      <span className={styles.exam}>
        <SkeletonText>{SKETCH_WORDS.exam}</SkeletonText>
      </span>
      <div className={styles.caseinfo}>
        <InfoChip
          className={classnames(styles.chipAccession, SKELETON_FILL)}
          glyph={<HiHashtag aria-hidden={"true"} />}
        >
          {SKETCH_WORDS.accession}
        </InfoChip>
        <InfoChip className={classnames(styles.chipDate, SKELETON_FILL)}>
          {formatStudyDate(new Date().toISOString())}
        </InfoChip>
      </div>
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
