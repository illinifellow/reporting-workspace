/**
 * Store registration of the winsync module.
 */
import { winsyncSlice } from "@/modules/winsync/reducer";
import { winsyncEffects } from "@/modules/winsync/sagas";
import type { StoreModule } from "@/store/registry";

/** The winsync module's slice and effects. */
export const winsyncStore = {
  name: "winsync",
  reducers: { winsync: winsyncSlice.reducer },
  effects: winsyncEffects,
} satisfies StoreModule;
