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
 * @param locale - BCP 47 locale of the date.
 * @returns E.g. `07/31/2026` for `en-US`; the input when it is not a date.
 */
export const formatStudyDate = (isoDate: string, locale: string) => {
  const date = new Date(`${isoDate}T00:00:00`);
  return Number.isNaN(date.getTime())
    ? isoDate
    : date.toLocaleDateString(locale, {
        month: "2-digit",
        day: "2-digit",
        year: "numeric",
      });
};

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
      date={formatStudyDate(study.studyDate, copy.dateLocale)}
      description={description}
    />
  );
};
