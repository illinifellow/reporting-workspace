/**
 * Store registration of the assist module.
 */
import { assistSlice } from "@/modules/assist/reducer";
import { assistEffects } from "@/modules/assist/sagas";
import type { StoreModule } from "@/store/registry";

/** The assist module's slice and effects. */
export const assistStore = {
  name: "assist",
  reducers: { assist: assistSlice.reducer },
  effects: assistEffects,
} satisfies StoreModule;
