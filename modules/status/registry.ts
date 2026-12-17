/**
 * Store registration of the status module.
 */
import { statusSlice } from "@/modules/status/reducer";
import { statusEffects } from "@/modules/status/sagas";
import type { StoreModule } from "@/store/registry";

/** The status module's slice and the effect that keeps its activity registry current. */
export const statusStore = {
  name: "status",
  reducers: { status: statusSlice.reducer },
  effects: statusEffects,
} satisfies StoreModule;
