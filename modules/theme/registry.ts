/**
 * Theme registry and cookie helpers.
 *
 * The chosen theme is kept twice: in IndexedDB (the source of truth, synced later with the server)
 * and in a cookie, which `_document` reads to put `data-theme` on <html> in the server render, so
 * the first paint never flashes the wrong theme.
 */
import { z } from "zod";
import { parseConfig } from "@/config";
import rawThemeConfig from "@/modules/theme/config.yaml";

/** Validated theme config. */
export const THEME_CONFIG = parseConfig(
  z
    .object({
      themes: z
        .array(
          z
            .object({
              name: z.string().regex(/^[a-z]+$/),
              mode: z.enum(["dark", "light"]),
              canvas: z.string(),
            })
            .strict(),
        )
        .min(1),
      defaultTheme: z.string(),
      cookieName: z.string().min(1),
      cookieMaxAgeSeconds: z.number().int().positive(),
    })
    .strict()
    .refine(
      (config) =>
        config.themes.some((theme) => theme.name === config.defaultTheme),
      {
        message: "defaultTheme must be one of themes",
      },
    ),
  rawThemeConfig,
  "modules/theme/config.yaml",
);

/** A theme name. */
export type ThemeName = string;

/** Names of every theme. */
export const THEME_NAMES: readonly ThemeName[] = THEME_CONFIG.themes.map(
  (theme) => theme.name,
);

/**
 * Narrows a value to a theme name.
 *
 * @param candidate - Anything.
 * @returns True for a configured theme name.
 */
/** The modes a theme is of. */
export const THEME_MODES = ["light", "dark"] as const;

/** A theme's mode: light or dark. */
export type ThemeMode = (typeof THEME_MODES)[number];

/**
 * @param mode - A mode.
 * @returns The first configured theme of that mode, the default theme when none is.
 */
export const themeOfMode = (mode: ThemeMode): ThemeName =>
  THEME_CONFIG.themes.find((theme) => theme.mode === mode)?.name ??
  THEME_CONFIG.defaultTheme;

/**
 * @param theme - A theme name.
 * @returns Its mode; `dark` for a name the config does not hold.
 */
export const modeOfTheme = (theme: ThemeName): ThemeMode =>
  THEME_CONFIG.themes.find((entry) => entry.name === theme)?.mode ?? "dark";

export const isThemeName = (candidate: unknown): candidate is ThemeName =>
  typeof candidate === "string" && THEME_NAMES.includes(candidate);

/**
 * Reads the theme from a `Cookie` header or `document.cookie`.
 *
 * @param cookieHeader - The cookie string, possibly absent.
 * @returns The theme in the cookie when valid, else the default theme.
 */
export const themeFromCookie = (
  cookieHeader: string | undefined,
): ThemeName => {
  const value = cookieHeader
    ?.split(";")
    .map((part) => part.trim())
    .find((part) => part.startsWith(`${THEME_CONFIG.cookieName}=`))
    ?.slice(THEME_CONFIG.cookieName.length + 1);
  return isThemeName(value) ? value : THEME_CONFIG.defaultTheme;
};

/**
 * The cookie string that stores a theme.
 *
 * @param theme - Theme to store.
 * @returns A `document.cookie` assignment value.
 */
export const themeCookie = (theme: ThemeName): string =>
  `${THEME_CONFIG.cookieName}=${theme}; Path=/; Max-Age=${THEME_CONFIG.cookieMaxAgeSeconds}; SameSite=Strict; Secure`;
