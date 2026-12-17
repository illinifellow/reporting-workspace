/**
 * Selectors of the `settings` slice.
 */
import type { RootState } from "@/store/state";

/**
 * @param state - Root state.
 * @returns Every preference.
 */
export const selectPreferences = (state: RootState) =>
  state.settings.data.preferences;

/**
 * @param state - Root state.
 * @returns The open section of the settings screen.
 */
export const selectSettingsSection = (state: RootState) =>
  state.settings.ui.section;

/**
 * @param state - Root state.
 * @returns Whether to open the next unread case after signing.
 */
export const selectAutoNext = (state: RootState) =>
  state.settings.data.preferences.workflow.autoNext;
