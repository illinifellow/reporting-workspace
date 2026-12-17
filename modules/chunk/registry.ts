/**
 * @file The chunk module in the store: no slice, only the saga that offers a reload after a part
 * of the application could not be loaded.
 */
import { chunkEffects } from "@/modules/chunk/sagas";
import type { StoreModule } from "@/store/registry";

/** The chunk module's store entry: no reducer, only the reload watcher. */
export const chunkStore = {
  name: "chunk",
  reducers: {},
  effects: chunkEffects,
} satisfies StoreModule;
