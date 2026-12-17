/**
 * @file The state sync module in the store: its slice and its watchers.
 */
import { stateSyncSlice } from "@/modules/statesync/reducer";
import { stateSyncEffects } from "@/modules/statesync/sagas";
import type { StoreModule } from "@/store/registry";

/** The state sync module's store entry: its slice and its watchers. */
export const stateSyncStore = {
  name: "statesync",
  reducers: { statesync: stateSyncSlice.reducer },
  effects: stateSyncEffects,
} satisfies StoreModule;
