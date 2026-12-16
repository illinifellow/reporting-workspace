/**
 * The `settings` slice: the reader's preferences and the settings screen's open section.
 *
 * Preferences start from the configured defaults, are replaced by the stored ones once read, and
 * change one field at a time (`SET_PREFERENCE { section, key, value }`); the persistence saga
 * writes them back and says "Setting saved" in the status bar. A stored record from an older
 * version is merged over the defaults field by field, so a new preference never breaks a load.
 */
import { createSlice, type PayloadAction } from "@reduxjs/toolkit";
import type { ThemeName } from "@/modules/theme";
import {
  SETTINGS_CONFIG,
  type Preferences,
  type ResetScope,
  type SettingsSection,
} from "@/modules/settings/config";
import type { RequestError, RequestState } from "@/store/types";

/** A section of preferences. */
export type PreferenceSection = keyof Preferences;

/** Payload of {@link settingsActions.SET_PREFERENCE}. */
export type SetPreferencePayload = {
  [Section in PreferenceSection]: {
    [Key in keyof Preferences[Section]]: {
      section: Section;
      key: Key;
      value: Preferences[Section][Key];
    };
  }[keyof Preferences[Section]];
}[PreferenceSection];

/** One reset a row asks for: its scope, and for `preferences` the one section it covers. */
export interface ResetRequest {
  scope: ResetScope;
  section?: PreferenceSection;
}

/**
 * @param request - The reset.
 * @returns The key its request state is kept under: the scope, or `preferences.<section>`.
 */
export const resetKeyOf = ({ scope, section }: ResetRequest): string =>
  section ? `${scope}.${section}` : scope;

/** State of the `settings` slice. */
export interface SettingsState {
  data: { preferences: Preferences };
  ui: { section: SettingsSection };
  requests: {
    readPreferences: RequestState;
    writePreferences: RequestState;
    resetDemo: RequestState;
    /** Each reset row's run, by {@link resetKeyOf}; absent: idle. */
    resets: Partial<Record<string, RequestState>>;
  };
  errors: {
    readPreferences: RequestError;
    writePreferences: RequestError;
    resetDemo: RequestError;
  };
}

/** Initial state. */
export const SETTINGS_INITIAL_STATE: SettingsState = {
  data: { preferences: SETTINGS_CONFIG.defaults },
  ui: { section: SETTINGS_CONFIG.sections[0].id },
  requests: {
    readPreferences: "idle",
    writePreferences: "idle",
    resetDemo: "idle",
    resets: {},
  },
  errors: { readPreferences: null, writePreferences: null, resetDemo: null },
};

/** The slice. */
export const settingsSlice = createSlice({
  name: "settings",
  initialState: SETTINGS_INITIAL_STATE,
  reducers: {
    READ_PREFERENCES: (state) => {
      state.requests.readPreferences = "pending";
    },
    READ_PREFERENCES_SUCCESS: (state, action: PayloadAction<Preferences>) => {
      state.requests.readPreferences = "success";
      state.data.preferences = action.payload;
    },
    READ_PREFERENCES_FAILURE: (state, action: PayloadAction<RequestError>) => {
      state.requests.readPreferences = "failure";
      state.errors.readPreferences = action.payload;
    },
    SET_PREFERENCE: (state, action: PayloadAction<SetPreferencePayload>) => {
      const { section, key, value } = action.payload;
      (state.data.preferences[section] as Record<string, unknown>)[key] = value;
    },
    RESET_PREFERENCES: (
      state,
      action: PayloadAction<{
        section: PreferenceSection;
        keys: readonly string[];
      }>,
    ) => {
      const { section, keys } = action.payload;
      const target = state.data.preferences[section] as Record<string, unknown>;
      const defaults = SETTINGS_CONFIG.defaults[section] as Record<
        string,
        unknown
      >;
      keys.forEach((key) => {
        target[key] = structuredClone(defaults[key]);
      });
    },
    WRITE_PREFERENCES_SUCCESS: (state) => {
      state.requests.writePreferences = "success";
    },
    WRITE_PREFERENCES_FAILURE: (state, action: PayloadAction<RequestError>) => {
      state.requests.writePreferences = "failure";
      state.errors.writePreferences = action.payload;
    },
    OPEN_SECTION: (state, action: PayloadAction<SettingsSection>) => {
      state.ui.section = action.payload;
    },
    /** Runs one reset (the saga carries it out); its button spins meanwhile. */
    RESET: (state, action: PayloadAction<ResetRequest>) => {
      state.requests.resets[resetKeyOf(action.payload)] = "pending";
    },
    RESET_SUCCESS: (state, action: PayloadAction<ResetRequest>) => {
      state.requests.resets[resetKeyOf(action.payload)] = "success";
    },
    RESET_FAILURE: (state, action: PayloadAction<ResetRequest>) => {
      state.requests.resets[resetKeyOf(action.payload)] = "failure";
    },
    /** The finished reset's word has been shown long enough: the button comes back. */
    RESET_SETTLED: (state, action: PayloadAction<ResetRequest>) => {
      delete state.requests.resets[resetKeyOf(action.payload)];
    },
    /** Resets the demo dataset on the server (admin only); the page reloads on success. */
    RESET_DEMO: (state) => {
      state.requests.resetDemo = "pending";
      state.errors.resetDemo = null;
    },
    RESET_DEMO_SUCCESS: (state) => {
      state.requests.resetDemo = "success";
    },
    RESET_DEMO_FAILURE: (state, action: PayloadAction<RequestError>) => {
      state.requests.resetDemo = "failure";
      state.errors.resetDemo = action.payload;
    },
    /** Switches between the two themes (the theme module applies it). */
    TOGGLE_THEME: () => undefined,
    /** Shows a named theme (the theme module carries it out and keeps it). */
    SET_THEME: (_state, _action: PayloadAction<ThemeName>) => undefined,
  },
});

/** Actions of the slice. */
export const settingsActions = settingsSlice.actions;
