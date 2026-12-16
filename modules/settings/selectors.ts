/**
 * Selectors of the `settings` slice.
 */
import type { RootState } from "@/store/state";

/** @returns Every preference. */
export const selectPreferences = (state: RootState) =>
  state.settings.data.preferences;

/** @returns The open section of the settings screen. */
export const selectSettingsSection = (state: RootState) =>
  state.settings.ui.section;

/** @returns Whether to open the next unread case after signing. */
export const selectAutoNext = (state: RootState) =>
  state.settings.data.preferences.workflow.autoNext;

/** @returns The avatar seed override, or `null` for the profile's own. */
export const selectAvatarSeed = (state: RootState) =>
  state.settings.data.preferences.profile.avatarSeed;
