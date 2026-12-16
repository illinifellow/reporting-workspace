/**
 * Store registration of the workstation module.
 */
import { workstationSlice } from "@/modules/workstation/reducer";
import { workstationEffects } from "@/modules/workstation/sagas";
import type { StoreModule } from "@/store/registry";

/** The workstation module's slice and effects. */
export const workstationStore = {
  name: "workstation",
  reducers: { workstation: workstationSlice.reducer },
  effects: workstationEffects,
} satisfies StoreModule;
