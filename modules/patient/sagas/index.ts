/**
 * Effects of the patient sheet:
 * - read: `case/OPENED` → `GET_INFO` → `GET /api/cases/{id}`, keeping the patient and studies;
 * - choices: restored from browser storage at start, written after each toggle.
 */
import {
  call,
  fork,
  put,
  select,
  takeEvery,
  takeLatest,
} from "redux-saga/effects";
import { caseActions } from "@/modules/case/reducer";
import { apiRequest } from "@/modules/http";
import { DEFAULT_LOCALE } from "@/modules/i18n";
import { logger } from "@/modules/logger";
import { noticesActions } from "@/modules/notices/reducer";
import { PATIENT_CONFIG, SECTION_IDS } from "@/modules/patient/config";
import {
  DEFAULT_CHOICES,
  patientActions,
  type SheetChoices,
} from "@/modules/patient/reducer";
import { resolvePatientStrings } from "@/modules/patient/strings";
import type { CaseInfo } from "@/modules/patient/types";
import {
  isIndexedDbAvailable,
  readSetting,
  writeSetting,
} from "@/modules/storage";
import { toRequestError } from "@/modules/user/sagas";
import type { RootState } from "@/store/state";

/**
 * Reads stored choices, keeping only well-formed values.
 *
 * @param stored - Whatever storage held.
 * @returns The choices; a missing or malformed field takes its default.
 */
export const parseChoices = (stored: unknown): SheetChoices => {
  if (typeof stored !== "object" || stored === null) return DEFAULT_CHOICES;
  const { shown, open } = stored as Record<string, unknown>;
  const openRecord =
    typeof open === "object" && open !== null
      ? (open as Record<string, unknown>)
      : {};
  return {
    shown: typeof shown === "boolean" ? shown : DEFAULT_CHOICES.shown,
    open: Object.fromEntries(
      SECTION_IDS.map((id) => [
        id,
        typeof openRecord[id] === "boolean"
          ? openRecord[id]
          : DEFAULT_CHOICES.open[id],
      ]),
    ) as SheetChoices["open"],
  };
};

/**
 * Reads the patient and studies of a case.
 *
 * @param action - `GET_INFO { caseId }`.
 */
export function* getInfoSaga({
  payload: { caseId },
}: ReturnType<typeof patientActions.GET_INFO>) {
  try {
    const info: CaseInfo = yield call(
      apiRequest<CaseInfo>,
      `/api/cases/${caseId}`,
    );
    yield put(
      patientActions.GET_INFO_SUCCESS({
        caseId,
        info: {
          patient: info.patient,
          target: info.target,
          priors: info.priors,
        },
      }),
    );
  } catch (error) {
    logger.error("patient details load failed", { caseId }, error);
    yield put(
      patientActions.GET_INFO_FAILURE({ caseId, error: toRequestError(error) }),
    );
    yield put(
      noticesActions.SHOW({
        kind: "error",
        message: resolvePatientStrings(DEFAULT_LOCALE).loadFailed,
      }),
    );
  }
}

/** Restores the reader's choices once at start. */
export function* restoreChoicesSaga() {
  if (!isIndexedDbAvailable()) return;
  try {
    const stored: unknown = yield call(readSetting, PATIENT_CONFIG.settingKey);
    if (stored !== undefined)
      yield put(patientActions.CHOICES_RESTORED(parseChoices(stored)));
  } catch (error) {
    logger.error("patient sheet choices restore failed", {}, error);
  }
}

/** Writes the reader's choices after a toggle. */
export function* storeChoicesSaga() {
  if (!isIndexedDbAvailable()) return;
  const choices: SheetChoices = yield select(
    (state: RootState) => state.patient.ui,
  );
  try {
    yield call(writeSetting, PATIENT_CONFIG.settingKey, choices);
  } catch (error) {
    logger.error("patient sheet choices write failed", {}, error);
  }
}

/**
 * Reads the open case's details.
 *
 * @param action - `case/OPENED { id }`.
 */
export function* caseOpenedSaga({
  payload,
}: ReturnType<typeof caseActions.OPENED>) {
  yield put(patientActions.GET_INFO({ caseId: payload.id }));
}

/**
 * Effects the module starts.
 *
 * @returns The watchers.
 */
export const patientEffects = () => [
  fork(restoreChoicesSaga),
  takeLatest(caseActions.OPENED.type, caseOpenedSaga),
  takeEvery(patientActions.GET_INFO.type, getInfoSaga),
  takeLatest(
    [patientActions.TOGGLE_SHOWN.type, patientActions.TOGGLE_SECTION.type],
    storeChoicesSaga,
  ),
];
