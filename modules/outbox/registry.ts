/**
 * The outbox module in the store: its slice and the sagas that send the journal.
 */
import { outboxSlice } from "@/modules/outbox/reducer";
import { outboxEffects } from "@/modules/outbox/sagas";
import type { StoreModule } from "@/store/registry";

/** The outbox module. */
export const outboxStore = {
  name: "outbox",
  reducers: { outbox: outboxSlice.reducer },
  effects: outboxEffects,
} satisfies StoreModule;
