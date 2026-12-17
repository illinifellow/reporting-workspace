/**
 * One case as a card, the worklist's form in a narrow pane, one calm line per fact, each ending in
 * an ellipsis when it runs out of room:
 * - the patient's name, and when the report was last edited (for the statuses of `editedShownFor`);
 * - age · sex · region · the target study's description;
 * - the accession (copied on a press) and the study date;
 * - the priors: their count and the latest one's date;
 * - the status chip (a hold counts down in it), and how long the case has waited in the queue (for
 *   the statuses of `waitingShownFor`).
 * The patient's name is the button that opens the case; it stretches over the whole card, so the
 * card is one target, and the accession stands above it as a control of its own.
 * {@link CaseCardSketch} is the card's skeleton, line for line.
 */
import classnames from "classnames";
import { forwardRef } from "react";
import { Copy2Clipboard } from "@/components/copy2clipboard";
import { writeTextToClipboard } from "@/modules/clipboard";
import { Skeleton } from "@/components/skeleton";
import { formatUiString, useStrings, ValueText } from "@/modules/i18n";
import { SexMark } from "@/components/sexmark";
import { StatusChip } from "@/modules/worklist/components/statusChip";
import {
  formatEdited,
  formatExactTime,
  formatPriorsSummary,
  formatStudyDate,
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
    const patientStrings = useStrings(resolvePatientStrings);
    return (
      <div
        className={classnames(styles.card, {
          [styles._current]: current,
          [styles._open]: open,
        })}
        data-case={item.id}
      >
        <span className={styles.line}>
          <button
            ref={ref}
            type={"button"}
            className={`${styles.name} truncate`}
            aria-current={open || undefined}
            aria-label={formatUiString(strings.open, {
              name: item.patientName,
            })}
            onClick={() => onOpen(item.id)}
          >
            {item.patientName}
          </button>
          {WORKLIST_CONFIG.editedShownFor.includes(item.status) ? (
            <span
              className={styles.aside}
              title={formatExactTime(item.updatedAt)}
            >
              <ValueText
                template={strings.edited}
                values={{ when: formatEdited(item.updatedAt, now, strings) }}
              />
            </span>
          ) : null}
        </span>
        <span className={`${styles.meta} truncate`}>
          <span className={"mono"}>
            {formatAge(item.ageYears, patientStrings)}
          </span>
          {" · "}
          <SexMark sex={item.sex} />
          {` · ${strings.regions[item.region]} · `}
          <span title={item.description}>
            {readableDescription(item.description)}
          </span>
        </span>
        <span className={styles.line}>
          <span className={`${styles.accession} mono`}>
            <Copy2Clipboard
              text={item.accession}
              copyAriaLabel={formatUiString(strings.copyAccession, {
                accession: item.accession,
              })}
              writeToClipboard={writeTextToClipboard}
              onCopyFailed={onCopyFailed}
            />
          </span>
          <span
            className={styles.aside}
            title={formatStudyDate(item.studyDate, true)}
          >
            <ValueText
              template={strings.scanned}
              values={{ date: formatStudyDate(item.studyDate) }}
            />
          </span>
        </span>
        <span className={`${styles.meta} truncate`}>
          {formatPriorsSummary(item.priorsCount, item.lastPriorDate, strings)}
        </span>
        <span className={classnames(styles.line, styles.foot)}>
          <StatusChip
            status={item.status}
            holdUntil={item.holdUntil}
            now={now}
          />
          {WORKLIST_CONFIG.waitingShownFor.includes(item.status) ? (
            <span
              className={styles.aside}
              title={formatUiString(strings.receivedAt, {
                time: formatExactTime(item.receivedAt),
              })}
            >
              <ValueText
                template={strings.inQueue}
                values={{
                  duration: formatWaiting(item.receivedAt, now, strings),
                }}
              />
            </span>
          ) : null}
        </span>
      </div>
    );
  },
);

/**
 * The card's skeleton: the same box, insets and lines, each line a bar of the length its text
 * usually runs to, the status line a chip.
 *
 * @returns The sketch.
 */
export const CaseCardSketch = () => (
  <div className={classnames(styles.card, styles._sketch)} aria-hidden={"true"}>
    <span className={styles.line}>
      <Skeleton shape={"bar"} width={"45%"} />
      <Skeleton shape={"bar"} width={"22%"} />
    </span>
    <span className={styles.meta}>
      <Skeleton shape={"bar"} width={"80%"} />
    </span>
    <span className={styles.line}>
      <Skeleton shape={"bar"} width={"30%"} />
      <Skeleton shape={"bar"} width={"28%"} />
    </span>
    <span className={styles.meta}>
      <Skeleton shape={"bar"} width={"55%"} />
    </span>
    <span className={classnames(styles.line, styles.foot)}>
      <Skeleton shape={"chip"} />
      <Skeleton shape={"bar"} width={"24%"} />
    </span>
  </div>
);

export default CaseCard;
