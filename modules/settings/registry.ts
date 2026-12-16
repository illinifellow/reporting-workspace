/**
 * Store registration of the settings module.
 */
import { settingsSlice } from "@/modules/settings/reducer";
import { settingsEffects } from "@/modules/settings/sagas";
import type { StoreModule } from "@/store/registry";

/** The settings module's slice and effects. */
export const settingsStore = {
  name: "settings",
  reducers: { settings: settingsSlice.reducer },
  effects: settingsEffects,
} satisfies StoreModule;
