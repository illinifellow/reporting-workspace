/**
 * Store registration of the user module.
 */
import { userEffects } from "@/modules/user/sagas";
import { userSlice } from "@/modules/user/reducer";
import type { StoreModule } from "@/store/registry";

/** The user module's slice and effects. */
export const userStore = {
  name: "user",
  reducers: { user: userSlice.reducer },
  effects: userEffects,
} satisfies StoreModule;
