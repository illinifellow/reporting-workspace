/**
 * Commands of the patient sheet: show or hide the open case's patient details under its card.
 */
import { LuIdCard } from "react-icons/lu";
import type { CommandDescriptor } from "@/modules/command/types";
import { PATIENT_SURFACE } from "@/modules/patient/config";
import { patientActions } from "@/modules/patient/reducer";

/** The patient sheet's commands. */
export const PATIENT_COMMANDS: readonly CommandDescriptor[] = [
  {
    id: "case.info",
    area: "worklist",
    icon: LuIdCard,
    surface: () => PATIENT_SURFACE,
    when: (context) => (context.openCaseId ? null : "noCase"),
    run: () => patientActions.TOGGLE_SHOWN(),
  },
];
