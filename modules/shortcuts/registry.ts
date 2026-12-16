/**
 * Store registration of the shortcuts module.
 */
import { shortcutsSlice } from "@/modules/shortcuts/reducer";
import { shortcutsEffects } from "@/modules/shortcuts/sagas";
import type { StoreModule } from "@/store/registry";

/** The shortcuts module's slice and effects. */
export const shortcutsStore = {
  name: "shortcuts",
  reducers: { shortcuts: shortcutsSlice.reducer },
  effects: shortcutsEffects,
} satisfies StoreModule;
