/**
 * Store registration of the patient module.
 */
import { patientSlice } from "@/modules/patient/reducer";
import { patientEffects } from "@/modules/patient/sagas";
import type { StoreModule } from "@/store/registry";

/** The patient module's slice and effects. */
export const patientStore = {
  name: "patient",
  reducers: { patient: patientSlice.reducer },
  effects: patientEffects,
} satisfies StoreModule;
