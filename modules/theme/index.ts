/**
 * Public surface of the theme module.
 */
export {
  isThemeName,
  modeOfTheme,
  THEME_CONFIG,
  THEME_MODES,
  THEME_NAMES,
  themeCookie,
  themeFromCookie,
  themeOfMode,
  type ThemeMode,
  type ThemeName,
} from "@/modules/theme/registry";
export {
  currentTheme,
  THEME_SETTING_KEY,
  showTheme,
  ThemeProvider,
  toggleTheme,
  useTheme,
} from "@/modules/theme/context";
