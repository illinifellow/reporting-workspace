/**
 * Store registration of the workspace's OHIF extension: the `viewer` slice and the OHIF bridge.
 */
import { viewerSlice } from "@/modules/ohifext/reducer";
import { viewerEffects } from "@/modules/ohifext/sagas";
import type { StoreModule } from "@/store/registry";

/** The viewer slice and the bridge's effects. */
export const viewerStore = {
  name: "viewer",
  reducers: { viewer: viewerSlice.reducer },
  effects: viewerEffects,
} satisfies StoreModule;
