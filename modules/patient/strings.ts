/**
 * Copy of the patient sheet, resolved per locale (see `strings.yaml`).
 */
import { defineStrings } from "@/modules/i18n";
import rawStrings from "@/modules/patient/strings.yaml";
import type { SectionId } from "@/modules/patient/config";

/** Patient sheet copy of one locale. */
export interface PatientStrings {
  /** Accessible name of the sheet. */
  label: string;
  sections: Record<SectionId, string>;
  /** Name of a section heading's fold button, `{section}`. */
  toggleSection: string;
  /** Entry count after a closed section's heading, `{count}`. */
  count: string;
  facts: Record<"name" | "sex" | "age" | "birthDate" | "weight", string>;
  /** Printed name per DICOM sex code. */
  sexes: Record<string, string>;
  age: string;
  weight: string;
  notAvailable: string;
  noHistory: string;
  target: string;
  prior: string;
  studyUid: string;
  /** Name of a copy control, `{value}`. */
  copy: string;
  /** Name of a copy control once its value is copied. */
  copied: string;
  copyFailed: string;
  failed: string;
  retry: string;
  /** Notice of a failed load. */
  loadFailed: string;
}

/** Resolver of the patient sheet copy. */
export const resolvePatientStrings = defineStrings<PatientStrings>(
  rawStrings,
  "modules/patient/strings.yaml",
);
