/**
 * @file Store registration of the attention module: its slice and its watchers.
 */
import { attentionSlice } from "@/modules/attention/reducer";
import { attentionEffects } from "@/modules/attention/sagas";
import type { StoreModule } from "@/store/registry";

/** The attention module's slice and effects. */
export const attentionStore = {
  name: "attention",
  reducers: { attention: attentionSlice.reducer },
  effects: attentionEffects,
} satisfies StoreModule;
