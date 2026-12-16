/**
 * Store registration of the command module.
 */
import { commandSlice } from "@/modules/command/reducer";
import { commandEffects } from "@/modules/command/sagas";
import type { StoreModule } from "@/store/registry";

/** The command module's slice and effects. */
export const commandStore = {
  name: "command",
  reducers: { command: commandSlice.reducer },
  effects: commandEffects,
} satisfies StoreModule;
