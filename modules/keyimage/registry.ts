/**
 * Store registration of the key-image contract slice (its consumers run the effects: the OHIF
 * extension captures, the report inserts and uploads).
 */
import { keyImageSlice } from "@/modules/keyimage/reducer";
import type { StoreModule } from "@/store/registry";

/** The key-image module's slice. */
export const keyImageStore = {
  name: "keyImage",
  reducers: { keyImage: keyImageSlice.reducer },
  effects: () => [],
} satisfies StoreModule;
