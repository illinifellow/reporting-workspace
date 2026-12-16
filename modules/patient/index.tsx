/**
 * The patient sheet: the open case's patient, clinical history and studies, drawn under the
 * case in the worklist (card or row) while the reader keeps it shown (`case.info`). Every case
 * carries one, mounted only while its case is open or while it folds away after the case closes.
 */
import { usePresence } from "@/components/presence";
import { useStrings } from "@/modules/i18n";
import { logger } from "@/modules/logger";
import { noticesActions } from "@/modules/notices/reducer";
import { PatientPanel } from "@/modules/patient/components/panel";
import { PATIENT_SURFACE } from "@/modules/patient/config";
import { patientActions } from "@/modules/patient/reducer";
import {
  selectCaseInfo,
  selectCaseInfoRequest,
  selectIsSheetShown,
  selectOpenSections,
} from "@/modules/patient/selectors";
import { resolvePatientStrings } from "@/modules/patient/strings";
import { useAppDispatch, useAppSelector } from "@/store/hooks";

/** Props of {@link PatientSheet}. */
export interface PatientSheetProps {
  caseId: string;
  /** Whether its case is the open one; once false the sheet folds away before unmounting. */
  open: boolean;
  className?: string;
}

/**
 * @param props - {@link PatientSheetProps}.
 * @returns The sheet, a sketch while the case loads, or `null` while the reader keeps it hidden.
 */
export const PatientSheet = ({
  caseId,
  open: caseOpen,
  className,
}: PatientSheetProps) => {
  const dispatch = useAppDispatch();
  const strings = useStrings(resolvePatientStrings);
  const shown = useAppSelector(selectIsSheetShown);
  const presence = usePresence<HTMLDivElement>(shown && caseOpen);
  const info = useAppSelector(selectCaseInfo(caseId));
  const request = useAppSelector(selectCaseInfoRequest(caseId));
  const open = useAppSelector(selectOpenSections);
  if (!presence.mounted) return null;
  return (
    <div
      ref={presence.ref}
      {...presence.exitProps}
      role={"region"}
      aria-label={strings.label}
      data-surface={presence.exiting ? undefined : PATIENT_SURFACE}
      className={className}
    >
      <PatientPanel
        info={info}
        failed={request === "failure"}
        onRetry={() => dispatch(patientActions.GET_INFO({ caseId }))}
        open={open}
        onToggleSection={(section) =>
          dispatch(patientActions.TOGGLE_SECTION(section))
        }
        onCopyFailed={(error) => {
          logger.error("patient value copy failed", { caseId }, error);
          dispatch(
            noticesActions.SHOW({ kind: "error", message: strings.copyFailed }),
          );
        }}
        strings={strings}
      />
    </div>
  );
};

export default PatientSheet;
