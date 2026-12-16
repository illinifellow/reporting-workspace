/**
 * Store registration of the tracker module (effects only, no slice).
 */
import { trackerEffects } from "@/modules/tracker/sagas";
import type { StoreModule } from "@/store/registry";

/** The tracker module's effects. */
export const trackerStore = {
  name: "tracker",
  reducers: {},
  effects: trackerEffects,
} satisfies StoreModule;
