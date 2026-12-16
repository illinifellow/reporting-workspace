/**
 * What the case detail (`GET /api/cases/{id}`) carries about the patient and the studies.
 */

/** The patient of a case. */
export interface CasePatient {
  id: string;
  displayName: string;
  /** DICOM sex code: `F`, `M` or `O`. */
  sex: string;
  /** ISO date. */
  birthDate: string;
  ageYears: number;
  weightKg: number;
  clinicalHistory: string;
}

/** One study of a case: the target or a prior. */
export interface CaseStudy {
  id: string;
  studyInstanceUid: string;
  accession: string;
  /** ISO date. */
  studyDate: string;
  region: "cervical" | "lumbar";
  modality: string;
  description: string;
}

/** The patient and the studies of one case. */
export interface CaseInfo {
  patient: CasePatient;
  target: CaseStudy;
  /** In the case's prior order. */
  priors: CaseStudy[];
}
