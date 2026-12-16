/**
 * The `patient` slice: the patient and studies of each case read so far, whether the sheet under
 * the open case is shown, and which of its sections stand open.
 *
 * `GET_INFO { caseId }` reads one case; the sheet's choices are the reader's, kept in browser
 * storage and restored once at start (`CHOICES_RESTORED`).
 */
import { createSlice, type PayloadAction } from "@reduxjs/toolkit";
import { PATIENT_CONFIG, type SectionId } from "@/modules/patient/config";
import type { CaseInfo } from "@/modules/patient/types";
import type { RequestError, RequestState } from "@/store/types";

/** The reader's choices about the sheet. */
export interface SheetChoices {
  shown: boolean;
  open: Record<SectionId, boolean>;
}

/** State of the `patient` slice. */
export interface PatientState {
  data: { byCase: Record<string, CaseInfo> };
  ui: SheetChoices;
  /** Per case id. */
  requests: Record<string, RequestState>;
  /** Per case id. */
  errors: Record<string, RequestError>;
}

/** Choices of a first visit, from the config. */
export const DEFAULT_CHOICES: SheetChoices = {
  shown: PATIENT_CONFIG.shown,
  open: Object.fromEntries(
    PATIENT_CONFIG.sections.map((section) => [section.id, section.open]),
  ) as Record<SectionId, boolean>,
};

/** Initial state. */
export const PATIENT_INITIAL_STATE: PatientState = {
  data: { byCase: {} },
  ui: DEFAULT_CHOICES,
  requests: {},
  errors: {},
};

/** The slice. */
export const patientSlice = createSlice({
  name: "patient",
  initialState: PATIENT_INITIAL_STATE,
  reducers: {
    GET_INFO: (state, { payload }: PayloadAction<{ caseId: string }>) => {
      state.requests[payload.caseId] = "pending";
      state.errors[payload.caseId] = null;
    },
    GET_INFO_SUCCESS: (
      state,
      { payload }: PayloadAction<{ caseId: string; info: CaseInfo }>,
    ) => {
      state.data.byCase[payload.caseId] = payload.info;
      state.requests[payload.caseId] = "success";
    },
    GET_INFO_FAILURE: (
      state,
      { payload }: PayloadAction<{ caseId: string; error: RequestError }>,
    ) => {
      state.requests[payload.caseId] = "failure";
      state.errors[payload.caseId] = payload.error;
    },
    TOGGLE_SHOWN: (state) => {
      state.ui.shown = !state.ui.shown;
    },
    TOGGLE_SECTION: (state, { payload }: PayloadAction<SectionId>) => {
      state.ui.open[payload] = !state.ui.open[payload];
    },
    CHOICES_RESTORED: (state, { payload }: PayloadAction<SheetChoices>) => {
      state.ui = payload;
    },
  },
});

/** Actions of the slice. */
export const patientActions = patientSlice.actions;
