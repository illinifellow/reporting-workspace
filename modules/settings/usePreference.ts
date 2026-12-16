/**
 * One preference as a value and a setter, for a settings control.
 */
import { useCallback } from "react";
import type { Preferences } from "@/modules/settings/config";
import {
  settingsActions,
  type SetPreferencePayload,
} from "@/modules/settings/reducer";
import { selectPreferences } from "@/modules/settings/selectors";
import { useAppDispatch, useAppSelector } from "@/store/hooks";

/**
 * @param section - Preference section.
 * @param key - Preference key.
 * @returns `[value, set]`; `set` dispatches `settings/SET_PREFERENCE`.
 */
export const usePreference = <
  Section extends keyof Preferences,
  Key extends keyof Preferences[Section],
>(
  section: Section,
  key: Key,
): [Preferences[Section][Key], (value: Preferences[Section][Key]) => void] => {
  const dispatch = useAppDispatch();
  const value = useAppSelector(
    (state) => selectPreferences(state)[section][key],
  );
  const set = useCallback(
    (next: Preferences[Section][Key]) =>
      dispatch(
        settingsActions.SET_PREFERENCE({
          section,
          key,
          value: next,
        } as SetPreferencePayload),
      ),
    [dispatch, section, key],
  );
  return [value, set];
};
