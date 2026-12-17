/**
 * Pane themes: a pane set apart (the report) shows the light or dark mode the reader chose until the
 * app's theme is next switched, which puts every pane back on the app's theme; a toggle press always
 * lands on the theme opposite to what the pane shows. Breaks if the toggle reads the app's theme
 * where the pane has its own (the first press would do nothing), if "same as the app" leaves a stale
 * entry, if a switch of the app's theme leaves a pane on its own theme, or if a stored record from
 * before the preference existed stops loading.
 */
import { runSaga } from "redux-saga";
import {
  clearPaneThemesSaga,
  mergePreferences,
} from "@/modules/settings/sagas";
import { SETTINGS_CONFIG } from "@/modules/settings/config";
import {
  flippedPaneMode,
  paneThemeOf,
  setPaneTheme,
  withPaneTheme,
} from "@/modules/settings/paneTheme";
import { themeOfMode } from "@/modules/theme";

describe("pane themes", () => {
  it("follows the app while nothing is chosen, and shows a chosen mode", () => {
    expect(paneThemeOf({}, "report")).toBeUndefined();
    const chosen = withPaneTheme({}, "report", "light");
    expect(paneThemeOf(chosen, "report")).toBe(themeOfMode("light"));
    expect(paneThemeOf(chosen, "worklist")).toBeUndefined();
  });

  it("flips to the opposite of what the pane shows: the app's theme first, then its own", () => {
    expect(flippedPaneMode({}, "report", themeOfMode("dark"))).toBe("light");
    expect(flippedPaneMode({}, "report", themeOfMode("light"))).toBe("dark");
    // Set light under a dark app, then the app turned light: a press makes the report dark.
    expect(
      flippedPaneMode({ report: "light" }, "report", themeOfMode("light")),
    ).toBe("dark");
    expect(
      flippedPaneMode({ report: "dark" }, "report", themeOfMode("dark")),
    ).toBe("light");
  });

  it("clears the pane's entry when set back to the app's theme, leaving the others", () => {
    const action = setPaneTheme(
      { report: "light", worklist: "dark" },
      "report",
      null,
    );
    expect(action.payload).toEqual({
      section: "display",
      key: "paneThemes",
      value: { worklist: "dark" },
    });
  });

  it("loads a stored record without the preference, and drops a mode it does not know", () => {
    expect(
      mergePreferences({ display: { textSize: "large" } }).display,
    ).toEqual(expect.objectContaining({ textSize: "large", paneThemes: {} }));
    expect(
      mergePreferences({ display: { paneThemes: { report: "sepia" } } }).display
        .paneThemes,
    ).toEqual({});
    expect(
      mergePreferences({ display: { paneThemes: { report: "light" } } }).display
        .paneThemes,
    ).toEqual({ report: "light" });
  });

  it("puts every pane back on the app's theme when the app's theme is switched", async () => {
    const run = async (paneThemes: Record<string, "light" | "dark">) => {
      const dispatched: unknown[] = [];
      const state = {
        settings: {
          data: {
            preferences: {
              ...SETTINGS_CONFIG.defaults,
              display: { ...SETTINGS_CONFIG.defaults.display, paneThemes },
            },
          },
        },
      };
      await runSaga(
        {
          dispatch: (action) => dispatched.push(action),
          getState: () => state,
        },
        clearPaneThemesSaga,
      ).toPromise();
      return dispatched;
    };
    expect(await run({ report: "light" })).toEqual([
      setPaneTheme({ report: "light" }, "report", null),
    ]);
    // Nothing set apart: nothing to save, no "saved" notice.
    expect(await run({})).toEqual([]);
  });
});
