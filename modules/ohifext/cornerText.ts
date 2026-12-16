/**
 * The viewport's top-left corner text, as OHIF customizations: one line per configured DICOM
 * attribute of the image on screen, then the patient line (name, sex, age, birth date).
 *
 * Lines and words live in `config.yaml` (`cornerText`). Each value is read from the image the
 * viewport shows, so a prior study prints its own facts. Pure: OHIF calls the `condition` and
 * `contentF` functions with the overlay item's context.
 */
import { OHIFEXT_CONFIG } from "@/modules/ohifext/config";

/** DICOM attributes by keyword, as OHIF's metadata gives them (strings, person names, lists). */
type Attributes = Record<string, unknown>;

/** What OHIF passes an overlay item. */
export interface OverlayItemContext {
  studies?: Attributes[];
  studyMetadata?: Attributes;
  displaySet?: Attributes & { images?: Attributes[] };
  instance?: Attributes;
  formatters: { formatDate: (date: string, format?: string) => string };
}

/** One overlay line of OHIF's `viewportOverlay.*` customizations. */
export interface CornerTextItem {
  id: string;
  inheritsFrom: "ohif.overlayItem";
  label: string;
  title: string;
  /** Whether the line shows; absent means always. */
  condition?: (context: OverlayItemContext) => boolean;
  /** The line's text; `null` hides it. */
  contentF: (context: OverlayItemContext) => string | null;
}

/** Words of the patient line (`config.yaml` `cornerText.words`). */
export type PatientWords = (typeof OHIFEXT_CONFIG)["cornerText"]["words"];

const first = (value: unknown): unknown =>
  Array.isArray(value) ? value[0] : value;

/**
 * Reads an attribute of the image on screen.
 *
 * @param context - The overlay item's context.
 * @param attribute - DICOM keyword, e.g. `AccessionNumber`.
 * @returns The first value found on the study, study metadata, display set, its first image or
 *   the instance, in that order; `undefined` when none holds it.
 */
const readAttribute = (context: OverlayItemContext, attribute: string) =>
  context.studies?.[0]?.[attribute] ||
  context.studyMetadata?.[attribute] ||
  context.displaySet?.[attribute] ||
  context.displaySet?.images?.[0]?.[attribute] ||
  context.instance?.[attribute];

/**
 * Splits a DICOM date into its numbers.
 *
 * @param value - `YYYYMMDD` or `YYYY-MM-DD`.
 * @returns `[year, month, day]`, or `null` for anything else.
 */
const readDate = (value: unknown): [number, number, number] | null => {
  const parts = /^(\d{4})-?(\d{2})-?(\d{2})/.exec(
    String(first(value) ?? "").trim(),
  );
  return parts ? [Number(parts[1]), Number(parts[2]), Number(parts[3])] : null;
};

/**
 * Prints the patient line: name, sex, age and birth date, comma-separated.
 *
 * @param attributes - The image's attributes: `PatientName` (`Last^First^Middle`, a string or a
 *   DICOM JSON person name; printed `FIRST MIDDLE LAST` in capitals), `PatientSex` (`M`, `F`, `O`
 *   as the configured word; another code as written), `PatientAge` (`055Y`, `006M`, `003W`,
 *   `010D`; zero is ignored), `PatientBirthDate` and `StudyDate` (an age is computed from them
 *   when `PatientAge` is missing; today stands in for a missing study date).
 * @param words - The configured words; age templates carry `{value}`.
 * @param formatDate - OHIF's date formatter, called with `L` for the birth date.
 * @param today - The date a missing study date is read as.
 * @returns The line in capitals, e.g. `JOHN DOE, MALE, 55Y, 05/26/1959`; a missing part is left out
 *   with its comma; `null` when no part is known.
 */
export const formatPatientLine = (
  attributes: Attributes,
  words: PatientWords,
  formatDate: (date: string, format?: string) => string,
  today: Date = new Date(),
): string | null => {
  const rawName = first(attributes.PatientName);
  const name = (
    typeof rawName === "string"
      ? rawName
      : ((rawName as { Alphabetic?: string } | undefined)?.Alphabetic ?? "")
  )
    .split("=")[0]
    .split("^")
    .map((part) => part.trim());
  const [last = "", given = "", middle = ""] = name;
  const fullName = [given, middle, last]
    .filter(Boolean)
    .join(" ")
    .toUpperCase();
  const sexCode = String(first(attributes.PatientSex) ?? "")
    .trim()
    .toUpperCase();
  const sexWords: Record<string, string> = {
    M: words.sexMale,
    F: words.sexFemale,
    O: words.sexOther,
  };
  const sex = (sexWords[sexCode] ?? sexCode).toUpperCase();
  const birth = readDate(attributes.PatientBirthDate);
  const printAge = (value: number, template: string) =>
    template.replace("{value}", String(value)).toUpperCase();
  const readAge = () => {
    const parts = /^(\d{1,3})([YMWD])$/i.exec(
      String(first(attributes.PatientAge) ?? "").trim(),
    );
    const templates: Record<string, string> = {
      Y: words.ageYears,
      M: words.ageMonths,
      W: words.ageWeeks,
      D: words.ageDays,
    };
    if (parts && Number(parts[1]) > 0)
      return printAge(Number(parts[1]), templates[parts[2].toUpperCase()]);
    if (!birth) return "";
    const [studyYear, studyMonth, studyDay] = readDate(
      attributes.StudyDate,
    ) ?? [today.getFullYear(), today.getMonth() + 1, today.getDate()];
    const [birthYear, birthMonth, birthDay] = birth;
    const months =
      (studyYear - birthYear) * 12 +
      (studyMonth - birthMonth) -
      (studyDay < birthDay ? 1 : 0);
    if (months >= 12) return printAge(Math.floor(months / 12), words.ageYears);
    if (months >= 1) return printAge(months, words.ageMonths);
    const days = Math.round(
      (Date.UTC(studyYear, studyMonth - 1, studyDay) -
        Date.UTC(birthYear, birthMonth - 1, birthDay)) /
        86_400_000,
    );
    return days > 0 ? printAge(days, words.ageDays) : "";
  };
  const birthDate = birth
    ? formatDate(
        birth
          .map((part, index) => String(part).padStart(index ? 2 : 4, "0"))
          .join(""),
        "L",
      )
    : "";
  const line = [fullName, sex, readAge(), birthDate].filter(Boolean).join(", ");
  return line || null;
};

/**
 * Builds OHIF's customization of the top-left corner text from `config.yaml`.
 *
 * @returns One `customizationService` entry for OHIF's app config: `viewportOverlay.topLeft` set
 *   to the configured lines (dates through OHIF's formatter) and the patient line.
 */
export const buildCornerTextCustomization = (): {
  "viewportOverlay.topLeft": { $set: CornerTextItem[] };
} => {
  const { lines, patient, words } = OHIFEXT_CONFIG.cornerText;
  return {
    "viewportOverlay.topLeft": {
      $set: [
        ...lines.map(({ id, attribute, label, title }) => ({
          id,
          inheritsFrom: "ohif.overlayItem" as const,
          label,
          title,
          condition: (context: OverlayItemContext) =>
            Boolean(readAttribute(context, attribute)),
          contentF: (context: OverlayItemContext) => {
            const value = String(first(readAttribute(context, attribute)));
            return attribute.endsWith("Date")
              ? context.formatters.formatDate(value)
              : value;
          },
        })),
        {
          id: patient.id,
          inheritsFrom: "ohif.overlayItem" as const,
          label: "",
          title: patient.title,
          contentF: (context: OverlayItemContext) =>
            formatPatientLine(
              context.instance ?? context.displaySet?.images?.[0] ?? {},
              words,
              context.formatters.formatDate,
            ),
        },
      ],
    },
  };
};
