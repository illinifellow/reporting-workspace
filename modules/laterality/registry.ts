/**
 * Store registration of the laterality module.
 */
import { lateralitySlice } from "@/modules/laterality/reducer";
import { lateralityEffects } from "@/modules/laterality/sagas";
import type { StoreModule } from "@/store/registry";

/** The laterality module's slice and effects. */
export const lateralityStore = {
  name: "laterality",
  reducers: { laterality: lateralitySlice.reducer },
  effects: lateralityEffects,
} satisfies StoreModule;
