/**
 * Store registration of the history module.
 */
import { historySlice } from "@/modules/history/reducer";
import { historyEffects } from "@/modules/history/sagas";
import type { StoreModule } from "@/store/registry";

/** The history module's slice and effects. */
export const historyStore = {
  name: "history",
  reducers: { history: historySlice.reducer },
  effects: historyEffects,
} satisfies StoreModule;
