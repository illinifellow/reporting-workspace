/**
 * Pane themes: a pane set apart (the report) keeps the light or dark mode the reader chose, whatever
 * the app's theme does later, and a toggle press always lands on the theme opposite to what the pane
 * shows. Breaks if the toggle reads the app's theme where the pane has its own (the button would
 * do nothing on the first press after the app's theme changed), if "same as the app" leaves a stale
 * entry, or if a stored record from before the preference existed stops loading.
 */
import { mergePreferences } from "@/modules/settings/sagas";
import {
  flippedPaneMode,
  paneThemeOf,
  setPaneTheme,
  withPaneTheme,
} from "@/modules/settings/paneTheme";
import { themeOfMode } from "@/modules/theme";

describe("pane themes", () => {
  it("follows the app while nothing is chosen, and keeps a chosen mode whatever the app shows", () => {
    expect(paneThemeOf({}, "report")).toBeUndefined();
    const chosen = withPaneTheme({}, "report", "light");
    expect(paneThemeOf(chosen, "report")).toBe(themeOfMode("light"));
    // The app's theme is not an input: the pane shows light under either app theme.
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
});
