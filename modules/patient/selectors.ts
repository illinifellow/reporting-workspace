/**
 * Selectors of the `patient` slice.
 */
import type { SectionId } from "@/modules/patient/config";
import type { CaseInfo } from "@/modules/patient/types";
import type { RootState } from "@/store/state";
import type { RequestState } from "@/store/types";

/**
 * @param caseId - Case id.
 * @returns The case's patient and studies, or `undefined` before they are read.
 */
export const selectCaseInfo =
  (caseId: string) =>
  (state: RootState): CaseInfo | undefined =>
    state.patient.data.byCase[caseId];

/**
 * @param caseId - Case id.
 * @returns The state of the case's read, `idle` before the first.
 */
export const selectCaseInfoRequest =
  (caseId: string) =>
  (state: RootState): RequestState =>
    state.patient.requests[caseId] ?? "idle";

/**
 * @param state - Root state.
 * @returns Whether the sheet under the open case is shown.
 */
export const selectIsSheetShown = (state: RootState) => state.patient.ui.shown;

/**
 * @param state - Root state.
 * @returns Which sections of the sheet stand open, by section id.
 */
export const selectOpenSections = (
  state: RootState,
): Record<SectionId, boolean> => state.patient.ui.open;
