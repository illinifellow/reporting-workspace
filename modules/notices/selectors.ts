/**
 * @file Reads of the notices slice.
 */
import type { RootState } from "@/store/state";

/**
 * @param state - Root state.
 * @returns The notices on the stack, oldest first (fading ones included).
 */
export const selectNotices = (state: RootState) => state.notices.data.notices;
