/**
 * Public surface of the theme module.
 */
export {
  isThemeName,
  THEME_CONFIG,
  THEME_NAMES,
  themeCookie,
  themeFromCookie,
  type ThemeName,
} from "@/modules/theme/registry";
export {
  THEME_SETTING_KEY,
  showTheme,
  ThemeProvider,
  toggleTheme,
  useTheme,
} from "@/modules/theme/context";
