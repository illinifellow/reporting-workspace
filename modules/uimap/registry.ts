/**
 * Store registration of the live screen map.
 */
import { uimapSlice } from "@/modules/uimap/reducer";
import { uimapEffects } from "@/modules/uimap/sagas";
import type { StoreModule } from "@/store/registry";

/** The module's slice and effects. */
export const uimapStore = {
  name: "uimap",
  reducers: { uimap: uimapSlice.reducer },
  effects: uimapEffects,
} satisfies StoreModule;
