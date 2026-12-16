/**
 * Root state type, inferred from the root reducer built of the module slices.
 */
import type { rootReducer } from "@/store/configureStore";

/** The root state: one key per slice. */
export type RootState = ReturnType<typeof rootReducer>;
