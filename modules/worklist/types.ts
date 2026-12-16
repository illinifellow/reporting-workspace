/**
 * The worklist's case, as `GET /api/cases` returns it.
 */
import type { CASE_STATUSES } from "@/modules/worklist/config";

/** A case status. */
export type CaseStatus = (typeof CASE_STATUSES)[number];

/** One case of the worklist. */
export interface WorklistCase {
  id: string;
  status: CaseStatus;
  /** End of the hold after signing (ISO time), or `null`. */
  holdUntil: string | null;
  signedAt: string | null;
  updatedAt: string;
  latestSeq: number;
  patientName: string;
  sex: string;
  ageYears: number;
  accession: string;
  /** ISO date. */
  studyDate: string;
  region: "cervical" | "lumbar";
  description: string;
  priorsCount: number;
}
