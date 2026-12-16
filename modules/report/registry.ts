/**
 * Store registration of the report module.
 */
import { reportSlice } from "@/modules/report/reducer";
import { reportEffects } from "@/modules/report/sagas";
import type { StoreModule } from "@/store/registry";

/** The report module's slice and effects. */
export const reportStore = {
  name: "report",
  reducers: { report: reportSlice.reducer },
  effects: reportEffects,
} satisfies StoreModule;
