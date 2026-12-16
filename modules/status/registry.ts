/**
 * Store registration of the status module.
 */
import { statusSlice } from "@/modules/status/reducer";
import type { StoreModule } from "@/store/registry";

/** The status module's slice (it runs no effects of its own). */
export const statusStore = {
  name: "status",
  reducers: { status: statusSlice.reducer },
  effects: () => [],
} satisfies StoreModule;
