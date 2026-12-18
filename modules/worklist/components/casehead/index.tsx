/**
 * The head of a case, the same wherever a case is named (the worklist card, the Voice pane), line by
 * line:
 * - the patient's name, then their age and sex, quieter;
 * - the study: region and description, the region left out when the description names it;
 * - value chips, in the order a case is named by: the accession (copied on a press), the study
 *   date, and the number of priors (absent without priors; the latest one's date in its hint).
 * Codes and dates sit in monospace chips. A chip that does not fit whole leaves the row (the priors
 * first, then the date); the accession alone ends in an ellipsis when even it does not fit. As the
 * nearest size container widens the chips move up beside the name one by one, so the host gives
 * the head an inline-size container.
 */
import classnames from "classnames";
import type { ReactNode } from "react";
import { HiHashtag } from "react-icons/hi2";
import { LuHistory } from "react-icons/lu";
import { Chip } from "@/components/chip";
import { Copy2Clipboard } from "@/components/copy2clipboard";
import { SexMark } from "@/components/sexmark";
import { SKELETON_FILL, SkeletonText } from "@/components/skeleton";
import { writeTextToClipboard } from "@/modules/clipboard";
import { formatUiString, useStrings } from "@/modules/i18n";
import { logger } from "@/modules/logger";
import { noticesActions } from "@/modules/notices/reducer";
import { formatAge } from "@/modules/patient/format";
import { resolvePatientStrings } from "@/modules/patient/strings";
import {
  formatPriors,
  formatPriorsSummary,
  formatStudyDate,
  formatStudyLine,
  readableDescription,
} from "@/modules/worklist/format";
import { resolveWorklistStrings } from "@/modules/worklist/strings";
import type { WorklistCase } from "@/modules/worklist/types";
import styles from "@/modules/worklist/components/casehead/index.module.scss";
import { useAppDispatch } from "@/store/hooks";

/** Props of {@link CaseHead}. */
export interface CaseHeadProps {
  item: WorklistCase;
  /**
   * Draws the patient's name; gets the name's class and text. Absent: the name as plain text.
   * The worklist card makes it the button that opens the case.
   */
  renderName?: (className: string, name: string) => ReactNode;
  /** Called with the error when the clipboard refuses the accession. */
  onCopyFailed: (error: unknown) => void;
}

/**
 * @param props - {@link CaseHeadProps}.
 * @returns The case's head: name row, exam line and value chips.
 */
export const CaseHead = ({ item, renderName, onCopyFailed }: CaseHeadProps) => {
  const strings = useStrings(resolveWorklistStrings);
  const patientStrings = useStrings(resolvePatientStrings);
  const study = formatStudyLine(
    strings.regions[item.region],
    readableDescription(item.description),
  );
  const nameClass = classnames(styles.name, "truncate");
  return (
    <div className={styles.casehead}>
      <div className={styles.top}>
        {renderName ? (
          renderName(nameClass, item.patientName)
        ) : (
          <span className={nameClass}>{item.patientName}</span>
        )}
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
        <Chip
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
        </Chip>
        <Chip
          className={styles.chipDate}
          data-hint={formatUiString(strings.scanned, {
            date: formatStudyDate(item.studyDate, true),
          })}
        >
          {formatStudyDate(item.studyDate)}
        </Chip>
        {item.priorsCount > 0 ? (
          <Chip
            className={styles.chipPriors}
            glyph={<LuHistory aria-hidden={"true"} />}
            data-hint={formatPriorsSummary(
              item.priorsCount,
              item.lastPriorDate,
              strings,
            )}
          >
            {formatPriors(item.priorsCount, strings)}
          </Chip>
        ) : null}
      </div>
    </div>
  );
};

/** Unseen stand-ins for the sketch's words, as wide as a typical value (figure spaces). */
const SKETCH_WORDS = {
  name: " ".repeat(16),
  demo: " ".repeat(5),
  exam: " ".repeat(30),
  accession: " ".repeat(12),
} as const;

/**
 * Skeleton of {@link CaseHead}, line for line: the name, age and exam as filled runs of text, the
 * accession and study date as the real value chips filled (the date in today's format, so its chip
 * is the arriving one's width).
 *
 * @returns The sketch's rows.
 */
export const CaseHeadSketch = () => (
  <div className={styles.casehead}>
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
      <Chip
        className={classnames(styles.chipAccession, SKELETON_FILL)}
        glyph={<HiHashtag aria-hidden={"true"} />}
      >
        {SKETCH_WORDS.accession}
      </Chip>
      <Chip className={classnames(styles.chipDate, SKELETON_FILL)}>
        {formatStudyDate(new Date().toISOString())}
      </Chip>
    </div>
  </div>
);

/**
 * @returns The handler for a refused accession copy: logs the error and shows the error notice.
 */
export const useAccessionCopyFailed = () => {
  const dispatch = useAppDispatch();
  const strings = useStrings(resolveWorklistStrings);
  return (error: unknown) => {
    logger.error("accession copy failed", {}, error);
    dispatch(
      noticesActions.SHOW({ kind: "error", message: strings.copyFailed }),
    );
  };
};
