/**
 * Store registration of the case module.
 */
import { caseSlice } from "@/modules/case/reducer";
import type { StoreModule } from "@/store/registry";

/** The case module's slice (its consumers run the effects). */
export const caseStore = {
  name: "case",
  reducers: { case: caseSlice.reducer },
  effects: () => [],
} satisfies StoreModule;
