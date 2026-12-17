/**
 * The series panel's study rows, for OHIF's `studyBrowser.studyHeader`
 * customization: role tag (with two or more studies), accession, the case's study date and OHIF's
 * description.
 *
 * Reads the open case's studies (`caseStudies.ts`); a study the case does not list keeps OHIF's
 * date and shows no tag.
 */
import { StudyHeader } from "@/modules/ohifext/components/studyheader";
import { useCaseStudies } from "@/modules/ohifext/caseStudies";
import { resolveViewerPaneStrings } from "@/modules/ohifext/strings";
import { DEFAULT_LOCALE } from "@/modules/i18n";
import { formatDateTime } from "@/modules/datetime";

/** What OHIF's study item hands the header. */
export interface OhifStudyHeaderProps {
  StudyInstanceUID: string;
  /** OHIF's formatted study date. */
  date: string;
  description?: string;
}

/**
 * Writes an ISO date as the panel shows it.
 *
 * @param isoDate - `YYYY-MM-DD`.
 * @returns E.g. `31 Jul 2026` (`studyDate` of `modules/datetime/config.yaml`, as the worklist
 *   and the patient panel write it); the input when it is not a date.
 */
export const formatStudyDate = (isoDate: string) =>
  formatDateTime(isoDate, "studyDate") || isoDate;

/**
 * @param props - See {@link OhifStudyHeaderProps}.
 * @returns The study's row.
 */
export const CaseStudyHeader = ({
  StudyInstanceUID,
  date,
  description = "",
}: OhifStudyHeaderProps) => {
  const studies = useCaseStudies();
  const copy = resolveViewerPaneStrings(DEFAULT_LOCALE).studyHeader;
  const study = studies.find(
    (entry) => entry.studyInstanceUid === StudyInstanceUID,
  );
  if (!study)
    return (
      <StudyHeader
        identifier={StudyInstanceUID.split(".").pop() ?? ""}
        date={date}
        description={description}
      />
    );
  return (
    <StudyHeader
      tag={
        studies.length > 1
          ? study.role === "target"
            ? { label: copy.target, tone: "primary" }
            : { label: copy.prior, tone: "secondary" }
          : undefined
      }
      identifier={study.accession}
      date={formatStudyDate(study.studyDate)}
      description={description}
    />
  );
};
