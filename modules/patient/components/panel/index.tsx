/**
 * The patient sheet's body: three foldable sections — the patient's facts, the clinical history
 * and the case's studies (target first, then the priors in the case's order).
 *
 * A heading folds its section; a closed section states in brackets how many entries it holds.
 * Values copy themselves on a press. The role tag and the thread joining the studies are drawn
 * only when the case has priors: with one study there is nothing to tell apart or connect.
 * Without `info` the same sections are drawn as a sketch of the same size.
 */
import classnames from "classnames";
import { SexMark } from "@/components/sexmark";
import type { ReactNode } from "react";
import { LuChevronRight } from "react-icons/lu";
import Button from "@/components/button";
import { Skeleton } from "@/components/skeleton";
import { formatUiString } from "@/modules/i18n";
import { Copy2Clipboard } from "@/components/copy2clipboard";
import { writeTextToClipboard } from "@/modules/clipboard";
import { PATIENT_CONFIG, type SectionId } from "@/modules/patient/config";
import {
  resolvePatientFacts,
  stripCodeMarks,
  studyShortId,
} from "@/modules/patient/format";
import type { PatientStrings } from "@/modules/patient/strings";
import type { CaseInfo, CaseStudy } from "@/modules/patient/types";
import { formatStudyDate } from "@/modules/worklist/format";
import styles from "@/modules/patient/components/panel/index.module.scss";

/** Props of {@link PatientPanel}. */
export interface PatientPanelProps {
  /** The case's patient and studies; absent while they load or after a failed load. */
  info?: CaseInfo;
  /** The last load failed: a line and a retry replace the sketch. */
  failed: boolean;
  onRetry: () => void;
  /** Which sections stand open. */
  open: Record<SectionId, boolean>;
  onToggleSection: (section: SectionId) => void;
  /** Called with the error when the clipboard refuses a copy. */
  onCopyFailed: (error: unknown) => void;
  strings: PatientStrings;
  className?: string;
}

/** Fact rows and study rows the sketch draws. */
const { facts: SKETCH_FACTS, studies: SKETCH_STUDIES } = PATIENT_CONFIG.sketch;

/**
 * @param props - {@link PatientPanelProps}.
 * @returns The sheet body.
 */
export const PatientPanel = ({
  info,
  failed,
  onRetry,
  open,
  onToggleSection,
  onCopyFailed,
  strings,
  className,
}: PatientPanelProps) => {
  const copy = (text: string, extraClass?: string) => (
    <Copy2Clipboard
      text={text}
      copyAriaLabel={formatUiString(strings.copy, { value: text })}
      writeToClipboard={writeTextToClipboard}
      onCopyFailed={onCopyFailed}
      className={extraClass}
    />
  );
  if (!info && failed)
    return (
      <div className={classnames(styles.panel, styles._failed, className)}>
        <span className={styles.muted}>{strings.failed}</span>
        <Button variant={"secondary"} size={"small"} onClick={onRetry}>
          {strings.retry}
        </Button>
      </div>
    );
  const history = info ? stripCodeMarks(info.patient.clinicalHistory) : "";
  const studies: CaseStudy[] = info ? [info.target, ...info.priors] : [];
  const hasPriors = studies.length > 1;
  const facts = info ? resolvePatientFacts(info.patient, strings) : [];
  const bodies: Record<SectionId, { count: number; body: ReactNode }> = {
    patient: {
      count: facts.filter((fact) => fact.value).length,
      body: info ? (
        <dl className={styles.facts}>
          {facts.map((fact) => (
            <div key={fact.key} className={styles.fact}>
              <dt className={styles.label}>{fact.label}</dt>
              <dd className={classnames(styles.value, { mono: fact.mono })}>
                {fact.value && fact.key === "sex" ? (
                  <SexMark sex={info.patient.sex} className={styles.sex}>
                    {copy(fact.value)}
                  </SexMark>
                ) : fact.value ? (
                  copy(fact.value)
                ) : (
                  <span className={styles.muted}>{strings.notAvailable}</span>
                )}
              </dd>
            </div>
          ))}
        </dl>
      ) : (
        <div className={styles.facts} aria-hidden={"true"}>
          {Array.from({ length: SKETCH_FACTS }, (_unused, index) => (
            <div key={index} className={styles.fact}>
              <Skeleton shape={"bar"} width={"4.5rem"} />
              <Skeleton shape={"bar"} width={"7rem"} />
            </div>
          ))}
        </div>
      ),
    },
    history: {
      count: history ? history.split("\n").length : 0,
      body: info ? (
        history ? (
          <p className={classnames(styles.history, "selectable")}>{history}</p>
        ) : (
          <p className={styles.muted}>{strings.noHistory}</p>
        )
      ) : (
        <div className={styles.sketchLines} aria-hidden={"true"}>
          <Skeleton shape={"bar"} width={"100%"} />
          <Skeleton shape={"bar"} width={"70%"} />
        </div>
      ),
    },
    studies: {
      count: studies.length,
      body: info ? (
        <ol
          className={classnames(styles.studies, {
            [styles._thread]: hasPriors,
          })}
        >
          {studies.map((study, index) => (
            <li key={study.id} className={styles.study}>
              <span className={styles.studyLine}>
                {hasPriors && (
                  <span
                    className={classnames(styles.tag, {
                      [styles._target]: index === 0,
                    })}
                  >
                    {index === 0 ? strings.target : strings.prior}
                  </span>
                )}
                {copy(
                  studyShortId(study),
                  classnames(styles.accession, "mono"),
                )}
                <span className={classnames(styles.date, "mono")}>
                  {formatStudyDate(study.studyDate)}
                </span>
              </span>
              <span className={classnames(styles.description, "truncate")}>
                {study.description}
              </span>
              {copy(study.studyInstanceUid, classnames(styles.uid, "mono"))}
            </li>
          ))}
        </ol>
      ) : (
        <div className={styles.studies} aria-hidden={"true"}>
          {Array.from({ length: SKETCH_STUDIES }, (_unused, index) => (
            <div key={index} className={styles.study}>
              <span className={styles.studyLine}>
                <Skeleton shape={"bar"} width={"6rem"} />
                <Skeleton shape={"bar"} width={"4.5rem"} />
              </span>
              <Skeleton shape={"bar"} width={"75%"} />
              <Skeleton shape={"bar"} width={"90%"} />
            </div>
          ))}
        </div>
      ),
    },
  };
  return (
    <div
      className={classnames(styles.panel, className)}
      aria-busy={!info || undefined}
    >
      {PATIENT_CONFIG.sections.map(({ id }) => (
        <section key={id} className={styles.section}>
          <button
            type={"button"}
            className={styles.heading}
            aria-expanded={open[id]}
            aria-label={formatUiString(strings.toggleSection, {
              section: strings.sections[id],
            })}
            onClick={() => onToggleSection(id)}
          >
            <LuChevronRight className={styles.chevron} aria-hidden={"true"} />
            <span className={"truncate"}>{strings.sections[id]}</span>
            {!open[id] && info && (
              <span className={classnames(styles.count, "mono")}>
                {formatUiString(strings.count, {
                  count: String(bodies[id].count),
                })}
              </span>
            )}
          </button>
          {open[id] && <div className={styles.body}>{bodies[id].body}</div>}
        </section>
      ))}
    </div>
  );
};

export default PatientPanel;
