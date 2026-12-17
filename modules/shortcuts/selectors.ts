/**
 * Selectors of the keymap.
 */
import { createSelector } from "@reduxjs/toolkit";
import { COMMANDS } from "@/modules/command/catalog";
import { buildKeymap, findConflicts } from "@/modules/shortcuts/keymap";
import type { RootState } from "@/store/state";

/**
 * @param state - Root state.
 * @returns The reader's overrides.
 */
export const selectOverrides = (state: RootState) =>
  state.shortcuts.data.overrides;

/**
 * @param state - Root state.
 * @returns The open view of Settings → Shortcuts.
 */
export const selectShortcutsView = (state: RootState) =>
  state.shortcuts.ui.view;

/** The effective keymap. */
export const selectKeymap = createSelector([selectOverrides], (overrides) =>
  buildKeymap(COMMANDS, overrides),
);

/** Conflicting commands by command id. */
export const selectConflicts = createSelector([selectKeymap], (keymap) =>
  findConflicts(keymap, COMMANDS),
);

/**
 * Builds a selector of one command's binding.
 *
 * @param command - Command id.
 * @returns The selector; its result is `undefined` for an unknown command.
 */
export const selectBinding = (command: string) => (state: RootState) =>
  selectKeymap(state).find((binding) => binding.command === command);
