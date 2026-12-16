/**
 * Store registration of the worklist module.
 */
import { worklistSlice } from "@/modules/worklist/reducer";
import { worklistEffects } from "@/modules/worklist/sagas";
import type { StoreModule } from "@/store/registry";

/** The worklist module's slice and effects. */
export const worklistStore = {
  name: "worklist",
  reducers: { worklist: worklistSlice.reducer },
  effects: worklistEffects,
} satisfies StoreModule;
