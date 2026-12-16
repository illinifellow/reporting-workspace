/**
 * Pure helpers of the patient sheet: the patient's printed facts, the clinical history without
 * billing codes, and the short label of a study.
 */
import { formatUiString } from "@/modules/i18n";
import type { PatientStrings } from "@/modules/patient/strings";
import type { CasePatient, CaseStudy } from "@/modules/patient/types";

/** One row of the patient section. */
export interface PatientFact {
  key: keyof PatientStrings["facts"];
  label: string;
  /** Printed value; `null` when the case does not carry the fact. */
  value: string | null;
  /** Printed in the mono face (numbers and dates). */
  mono: boolean;
}

/** An ICD code mark (`ICD-10: M54.5`, `ICD:M51`) inside a history line. */
const CODE_MARK = /ICD(?:-?10)?\s*:\s*[A-Z][0-9]{1,2}(?:\.[0-9A-Z]{1,4})?/gi;

/**
 * Removes ICD code marks from a clinical history and tidies what they leave behind: empty
 * brackets, doubled commas and spaces, blank lines.
 *
 * @param history - History text, lines separated by `\n` or `\r\n`.
 * @returns The text a radiologist reads; empty when nothing but codes was there.
 */
export const stripCodeMarks = (history: string): string =>
  history
    .split(/\r?\n/)
    .map((line) =>
      line
        .replace(CODE_MARK, "")
        .replace(/\(\s*\)/g, "")
        .split(",")
        .map((part) => part.replace(/\s+/g, " ").trim())
        .filter(Boolean)
        .join(", "),
    )
    .filter(Boolean)
    .join("\n");

/**
 * Prints a date of birth.
 *
 * @param isoDate - ISO date.
 * @returns `12 Mar 1970`, empty for an empty date.
 */
export const formatBirthDate = (isoDate: string): string =>
  isoDate
    ? new Date(`${isoDate}T00:00:00`).toLocaleDateString("en-GB", {
        day: "numeric",
        month: "short",
        year: "numeric",
      })
    : "";

/**
 * The rows of the patient section, always the same five in the same order.
 *
 * @param patient - The case's patient.
 * @param strings - Sheet copy.
 * @returns Name, sex, age, date of birth and weight; a fact the case lacks (empty text, zero or
 *   negative number) has `value: null`.
 */
export const resolvePatientFacts = (
  patient: CasePatient,
  strings: PatientStrings,
): PatientFact[] => {
  const sex = patient.sex.trim().toUpperCase();
  const rows: [PatientFact["key"], string, boolean][] = [
    ["name", patient.displayName.trim(), false],
    ["sex", strings.sexes[sex] ?? sex, false],
    [
      "age",
      patient.ageYears > 0 ? formatAge(patient.ageYears, strings) : "",
      true,
    ],
    ["birthDate", formatBirthDate(patient.birthDate), true],
    [
      "weight",
      patient.weightKg > 0
        ? formatUiString(strings.weight, {
            value: String(Math.round(patient.weightKg)),
          })
        : "",
      true,
    ],
  ];
  return rows.map(([key, value, mono]) => ({
    key,
    label: strings.facts[key],
    value: value || null,
    mono,
  }));
};

/**
 * The short id of a study: its accession, else the last part of its Study Instance UID.
 *
 * @param study - A study.
 * @returns The id; empty when the study has neither.
 */
export const studyShortId = (
  study: Pick<CaseStudy, "accession" | "studyInstanceUid">,
): string =>
  study.accession.trim() || study.studyInstanceUid.split(".").pop() || "";

/**
 * The one way a patient's age is written ("46y"), everywhere it appears.
 *
 * @param years - Age in whole years.
 * @param strings - The patient copy (its `age` template).
 * @returns The age as text.
 */
export const formatAge = (
  years: number,
  strings: Pick<PatientStrings, "age">,
): string => formatUiString(strings.age, { value: String(years) });
