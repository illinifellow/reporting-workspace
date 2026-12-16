/**
 * Store registration of the voice module.
 */
import { voiceSlice } from "@/modules/voice/reducer";
import { voiceEffects } from "@/modules/voice/sagas";
import type { StoreModule } from "@/store/registry";

/** The voice module's slice and effects. */
export const voiceStore = {
  name: "voice",
  reducers: { voice: voiceSlice.reducer },
  effects: voiceEffects,
} satisfies StoreModule;
