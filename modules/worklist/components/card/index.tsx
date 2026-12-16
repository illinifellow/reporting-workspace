/**
 * One case as a card, the worklist's form in a narrow pane: the patient's name and the time of
 * the last update, the line "age · sex · region MRI · priors", the status chip and the study
 * date. The whole card is one button that opens the case.
 */
import classnames from "classnames";
import { forwardRef } from "react";
import { formatUiString, useStrings, ValueText } from "@/modules/i18n";
import { SexMark } from "@/components/sexmark";
import { StatusChip } from "@/modules/worklist/components/statusChip";
import {
  priorsTemplate,
  formatStudyDate,
  formatEdited,
  formatExactTime,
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
  now: number;
  onOpen: (id: string) => void;
}

/**
 * @param props - {@link CaseCardProps}.
 * @returns The card.
 */
export const CaseCard = forwardRef<HTMLButtonElement, CaseCardProps>(
  function CaseCard({ item, current, open, now, onOpen }, ref) {
    const strings = useStrings(resolveWorklistStrings);
    const patientStrings = useStrings(resolvePatientStrings);
    return (
      <button
        ref={ref}
        type={"button"}
        className={classnames(styles.card, {
          [styles._current]: current,
          [styles._open]: open,
        })}
        aria-current={open || undefined}
        aria-label={formatUiString(strings.open, { name: item.patientName })}
        data-case={item.id}
        onClick={() => onOpen(item.id)}
      >
        <span className={styles.top}>
          <span className={`${styles.name} truncate selectable`}>
            {item.patientName}
          </span>
          {WORKLIST_CONFIG.editedShownFor.includes(item.status) ? (
            <span
              className={styles.time}
              title={formatExactTime(item.updatedAt)}
            >
              <ValueText
                template={strings.edited}
                values={{ when: formatEdited(item.updatedAt, now, strings) }}
              />
            </span>
          ) : null}
        </span>
        <span className={`${styles.meta} clamp2`}>
          <span className={"mono"}>
            {formatAge(item.ageYears, patientStrings)}
          </span>
          {" · "}
          <SexMark sex={item.sex} />
          {` · ${strings.regions[item.region]} ${strings.modality} · `}
          <ValueText
            template={priorsTemplate(item.priorsCount, strings)}
            values={{ count: item.priorsCount }}
          />
        </span>
        <span className={styles.bottom}>
          <StatusChip
            status={item.status}
            holdUntil={item.holdUntil}
            now={now}
          />
          <span
            className={styles.date}
            title={formatStudyDate(item.studyDate, true)}
          >
            <ValueText
              template={strings.scanned}
              values={{ date: formatStudyDate(item.studyDate) }}
            />
          </span>
        </span>
      </button>
    );
  },
);

export default CaseCard;
