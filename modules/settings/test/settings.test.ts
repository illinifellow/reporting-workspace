/**
 * Preferences: a stored record merged over the defaults field by field, a change written back
 * and announced, a section reset. Breaks if an old or damaged record breaks the load, or if a
 * saved change stops saying "Setting saved".
 */
import { SETTINGS_CONFIG } from "@/modules/settings/config";
import { settingsActions } from "@/modules/settings/reducer";
import { mergePreferences } from "@/modules/settings/sagas";
import { createStore } from "@/store/configureStore";

describe("preferences", () => {
  it("keeps valid stored fields and the default for missing or invalid ones", () => {
    const merged = mergePreferences({
      workflow: { autoNext: false, pinActiveCase: "yes" },
      display: { textSize: "huge" },
      unknown: { x: 1 },
    });
    expect(merged.workflow.autoNext).toBe(false);
    expect(merged.workflow.pinActiveCase).toBe(
      SETTINGS_CONFIG.defaults.workflow.pinActiveCase,
    );
    expect(merged.display.textSize).toBe(
      SETTINGS_CONFIG.defaults.display.textSize,
    );
    expect(mergePreferences(null)).toEqual(SETTINGS_CONFIG.defaults);
  });

  it("switches Auto Next off and back by its default on reset", () => {
    const store = createStore();
    store.dispatch(
      settingsActions.SET_PREFERENCE({
        section: "workflow",
        key: "autoNext",
        value: false,
      }),
    );
    expect(store.getState().settings.data.preferences.workflow.autoNext).toBe(
      false,
    );
    store.dispatch(
      settingsActions.RESET_PREFERENCES({
        section: "workflow",
        keys: ["autoNext"],
      }),
    );
    expect(store.getState().settings.data.preferences.workflow.autoNext).toBe(
      true,
    );
  });

  it("writes a change and says it was saved", async () => {
    const store = createStore();
    store.dispatch(
      settingsActions.SET_PREFERENCE({
        section: "display",
        key: "bionicReading",
        value: true,
      }),
    );
    await new Promise((resolve) =>
      setTimeout(resolve, SETTINGS_CONFIG.saveDelayMs + 200),
    );
    expect(store.getState().settings.requests.writePreferences).toBe("success");
    expect(store.getState().status.data.messages.at(-1)?.key).toBe(
      "settingSaved",
    );
  });
});
