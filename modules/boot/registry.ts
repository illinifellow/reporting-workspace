/** The boot module's part of the store: one slice, no effects. */
import { bootSlice } from "@/modules/boot/reducer";
import type { StoreModule } from "@/store/registry";

/** The boot slice registered once in the root reducer. */
export const bootStore = {
  name: "boot",
  reducers: { boot: bootSlice.reducer },
  effects: () => [],
} satisfies StoreModule;
