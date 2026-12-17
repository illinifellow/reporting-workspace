/**
 * Selectors of the `winsync` slice.
 */
import type { RootState } from "@/store/state";

/**
 * @param state - Root state.
 * @returns Where each pane's window was last time.
 */
export const selectPlacements = (state: RootState) =>
  state.winsync.data.placements;

/**
 * @param state - Root state.
 * @returns The screens' usable areas, or `null` while the browser does not tell.
 */
export const selectScreens = (state: RootState) => state.winsync.data.screens;

/**
 * @param state - Root state.
 * @returns The `window-management` permission as last read, or `null` before the first read.
 */
export const selectScreensPermission = (state: RootState) =>
  state.winsync.data.screensPermission;
