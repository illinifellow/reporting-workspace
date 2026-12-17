/**
 * The patient sheet's body: three foldable sections that hold only what the case card above it
 * does not show — the patient's remaining facts (`facts` of the config), the clinical history and
 * the case's studies (this study first, then the priors in the case's order).
 *
 * Facts and studies are the same key/value rows, one step apart: a label, a dashed
 * {@link Leader}, the value at the right edge in monospace. A study's row is its accession and
 * date (behind a role tag when the case has priors); its description runs under it, with a quiet
 * "UID" that copies the study's DICOM UID whole. A heading folds its section; a closed section
 * states in brackets how many entries it holds. Values copy themselves on a press. Without `info`
 * the same sections are drawn as a sketch.
 */
import classnames from "classnames";
import type { ReactNode } from "react";
import { LuChevronRight } from "react-icons/lu";
import Button from "@/components/button";
import { Chip } from "@/components/chip";
import { Presence } from "@/components/presence";
import { Skeleton } from "@/components/skeleton";
import { formatUiString } from "@/modules/i18n";
import { Copy2Clipboard } from "@/components/copy2clipboard";
import { FieldArea } from "@/components/field/area";
import { Leader } from "@/components/leader";
import { writeTextToClipboard } from "@/modules/clipboard";
import { PATIENT_CONFIG, type SectionId } from "@/modules/patient/config";
import {
  resolvePatientFacts,
  stripCodeMarks,
  studyShortId,
} from "@/modules/patient/format";
import type { PatientStrings } from "@/modules/patient/strings";
import type { CaseInfo, CaseStudy } from "@/modules/patient/types";
import {
  formatStudyDate,
  readableDescription,
} from "@/modules/worklist/format";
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
  const facts = info
    ? resolvePatientFacts(info.patient, strings).filter((fact) =>
        PATIENT_CONFIG.facts.includes(fact.key),
      )
    : [];
  const bodies: Record<SectionId, { count: number; body: ReactNode }> = {
    patient: {
      count: facts.filter((fact) => fact.value).length,
      body: info ? (
        <dl className={styles.rows}>
          {facts.map((fact) => (
            <div key={fact.key} className={classnames(styles.row, "leaderRow")}>
              <dt className={styles.label}>{fact.label}</dt>
              <Leader />
              <dd className={classnames(styles.value, "mono")}>
                {fact.value ? (
                  copy(fact.value)
                ) : (
                  <span className={styles.missing}>{strings.notAvailable}</span>
                )}
              </dd>
            </div>
          ))}
        </dl>
      ) : (
        <div className={styles.rows} aria-hidden={"true"}>
          {Array.from({ length: SKETCH_FACTS }, (_unused, index) => (
            <div key={index} className={styles.sketchRow}>
              <Skeleton shape={"bar"} width={"5.5rem"} />
              <Skeleton shape={"bar"} width={"4rem"} />
            </div>
          ))}
        </div>
      ),
    },
    history: {
      count: history ? history.split("\n").length : 0,
      body: info ? (
        history ? (
          <FieldArea
            className={styles.history}
            readOnly={true}
            copy={{
              text: () => history,
              writeToClipboard: writeTextToClipboard,
              copyLabel: formatUiString(strings.copy, {
                value: strings.sections.history,
              }),
              copiedLabel: strings.copied,
              onCopyFailed,
            }}
          >
            {(controlClassName) => (
              <textarea
                className={classnames(
                  styles.historyText,
                  controlClassName,
                  "selectable",
                )}
                value={history}
                readOnly={true}
                rows={1}
                aria-label={strings.sections.history}
              />
            )}
          </FieldArea>
        ) : (
          <p className={styles.muted}>{strings.noHistory}</p>
        )
      ) : (
        <div className={styles.sketchWell} aria-hidden={"true"}>
          <Skeleton shape={"bar"} width={"85%"} />
          <Skeleton shape={"bar"} width={"55%"} />
        </div>
      ),
    },
    studies: {
      count: studies.length,
      body: info ? (
        <ol
          className={classnames(styles.rows, {
            [styles._thread]: hasPriors,
            [styles._studies]: true,
          })}
        >
          {studies.map((study, index) => (
            <li key={study.id} className={styles.study}>
              <span className={classnames(styles.row, "leaderRow")}>
                {hasPriors && (
                  <Chip
                    className={styles.tag}
                    tone={index === 0 ? "accent" : "neutral"}
                  >
                    {index === 0 ? strings.target : strings.prior}
                  </Chip>
                )}
                <span className={classnames(styles.accession, "mono")}>
                  {copy(studyShortId(study))}
                </span>
                <Leader className={styles.leader} />
                <span className={classnames(styles.value, "mono")}>
                  {copy(formatStudyDate(study.studyDate))}
                </span>
              </span>
              <span className={styles.row}>
                <span
                  className={classnames(styles.description, "truncate")}
                  data-hint={readableDescription(study.description)}
                  data-hint-clipped={""}
                >
                  {readableDescription(study.description)}
                </span>
              </span>
              <span className={styles.row}>
                <span className={styles.uid}>
                  <Copy2Clipboard
                    text={strings.studyUid}
                    full={study.studyInstanceUid}
                    hint={study.studyInstanceUid}
                    copyAriaLabel={formatUiString(strings.copy, {
                      value: `${strings.studyUid} ${study.studyInstanceUid}`,
                    })}
                    writeToClipboard={writeTextToClipboard}
                    onCopyFailed={onCopyFailed}
                  />
                </span>
              </span>
            </li>
          ))}
        </ol>
      ) : (
        <div className={styles.rows} aria-hidden={"true"}>
          {Array.from({ length: SKETCH_STUDIES }, (_unused, index) => (
            <div key={index} className={styles.study}>
              <span className={styles.sketchRow}>
                <span className={styles.sketchHead}>
                  <Skeleton shape={"chip"} width={"3.25rem"} />
                  <Skeleton shape={"bar"} width={"5.5rem"} />
                </span>
                <Skeleton shape={"bar"} width={"4.5rem"} />
              </span>
              <span className={styles.sketchRow}>
                <Skeleton shape={"bar"} width={"70%"} />
              </span>
              <span className={styles.sketchRow}>
                <Skeleton shape={"bar"} width={"4rem"} />
              </span>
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
            {/* The count shows while folded; it fades in and out with the fold. */}
            <Presence<HTMLSpanElement> open={!open[id] && !!info}>
              {({ ref, exitProps }) => (
                <span
                  ref={ref}
                  className={classnames(styles.count, "mono")}
                  {...exitProps}
                >
                  {formatUiString(strings.count, {
                    count: String(bodies[id].count),
                  })}
                </span>
              )}
            </Presence>
          </button>
          {/* The body unfolds from nothing to its height and folds back before it unmounts. */}
          <Presence<HTMLDivElement> open={open[id]}>
            {({ ref, exitProps }) => (
              <div ref={ref} className={styles.body} {...exitProps}>
                {bodies[id].body}
              </div>
            )}
          </Presence>
        </section>
      ))}
    </div>
  );
};

export default PatientPanel;
