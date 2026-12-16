/**
 * The worklist's case and page, as `GET /api/cases` returns them.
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

/** Case count per status. */
export type StatusTotals = Record<CaseStatus, number>;

/** One page of `GET /api/cases`. */
export interface WorklistPage {
  /** The page's cases, in the list's order. */
  cases: WorklistCase[];
  /** Cursor of the next page, `null` on the last one. */
  nextCursor: string | null;
  /** Per status: the cases matching the page's search. */
  totals: StatusTotals;
  /** Per status: every case of the reader, whatever the search. */
  unfilteredTotals: StatusTotals;
  /** The dataset the page was read from; a new one means the demo data was reset. */
  datasetEpoch: number;
}
