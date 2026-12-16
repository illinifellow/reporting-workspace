/**
 * Theme cookie: the server render reads the theme from the cookie, an unknown or missing value falls
 * back to graphite. Breaks if the first paint could flash a wrong or invalid theme.
 */
import { THEME_CONFIG, themeCookie, themeFromCookie } from "@/modules/theme";

describe("theme cookie", () => {
  it("reads a valid theme and falls back to the default otherwise", () => {
    expect(themeFromCookie("a=1; ui-theme=milk")).toBe("milk");
    expect(themeFromCookie("ui-theme=neon")).toBe(THEME_CONFIG.defaultTheme);
    expect(themeFromCookie(undefined)).toBe("graphite");
  });

  it("writes a long-lived, same-site cookie", () => {
    expect(themeCookie("milk")).toMatch(
      /^ui-theme=milk; Path=\/; Max-Age=\d+; SameSite=Strict; Secure$/,
    );
  });
});
