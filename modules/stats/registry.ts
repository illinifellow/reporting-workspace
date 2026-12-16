/**
 * Store registration of the Stats module.
 */
import { statsSlice } from "@/modules/stats/reducer";
import { statsEffects } from "@/modules/stats/sagas";
import type { StoreModule } from "@/store/registry";

/** The Stats module's slice and effects. */
export const statsStore = {
  name: "stats",
  reducers: { stats: statsSlice.reducer },
  effects: statsEffects,
} satisfies StoreModule;
