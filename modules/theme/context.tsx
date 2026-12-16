/**
 * Theme context: the active theme, applied to <html data-theme> and persisted.
 *
 * Starts from the theme the server rendered (`data-theme`, from the cookie), then reads the stored
 * choice from IndexedDB and applies it if it differs. `setTheme` applies at once and persists to both
 * IndexedDB and the cookie.
 */
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import { logger } from "@/modules/logger";
import {
  isIndexedDbAvailable,
  readSetting,
  writeSetting,
} from "@/modules/storage";
import {
  isThemeName,
  THEME_CONFIG,
  themeCookie,
  type ThemeName,
} from "@/modules/theme/registry";

/** IndexedDB setting key of the theme. */
export const THEME_SETTING_KEY = "theme";

/** What the theme context holds. */
interface ThemeContextValue {
  theme: ThemeName;
  setTheme: (theme: ThemeName) => void;
}

const ThemeContext = createContext<ThemeContextValue>({
  theme: THEME_CONFIG.defaultTheme,
  setTheme: () => undefined,
});

/**
 * Applies a theme to the document.
 *
 * @param theme - Theme name.
 */
const applyTheme = (theme: ThemeName): void => {
  document.documentElement.dataset.theme = theme;
};

/**
 * Provides the theme.
 *
 * @param props.initialTheme - Theme rendered by the server.
 * @param props.children - The application.
 * @returns The provider.
 */
export const ThemeProvider = ({
  initialTheme,
  children,
}: {
  initialTheme: ThemeName;
  children: ReactNode;
}) => {
  const [theme, setThemeState] = useState<ThemeName>(initialTheme);
  useEffect(() => {
    if (!isIndexedDbAvailable()) return;
    readSetting(THEME_SETTING_KEY)
      .then((stored) => {
        if (isThemeName(stored)) {
          setThemeState(stored);
          applyTheme(stored);
        }
      })
      .catch((error: unknown) => logger.error("theme read failed", {}, error));
  }, []);
  const setTheme = useCallback((next: ThemeName) => {
    if (!isThemeName(next)) return;
    setThemeState(next);
    applyTheme(next);
    document.cookie = themeCookie(next);
    writeSetting(THEME_SETTING_KEY, next).catch((error: unknown) =>
      logger.error("theme write failed", {}, error),
    );
  }, []);
  const value = useMemo(() => ({ theme, setTheme }), [theme, setTheme]);
  return (
    <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>
  );
};

/**
 * Reads the theme context.
 *
 * @returns `{ theme, setTheme }`.
 */
export const useTheme = (): ThemeContextValue => useContext(ThemeContext);
