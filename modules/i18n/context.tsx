/**
 * Locale context: the active UI locale for every component under the provider.
 *
 * The locale is the default one until a stored choice is read; with a single shipped locale it never
 * changes. `useLocale` gives the locale and a setter for the language switch.
 */
import {
  createContext,
  useContext,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import {
  DEFAULT_LOCALE,
  UI_LOCALES,
  type UiLocale,
} from "@/modules/i18n/strings";

/** What the locale context holds. */
interface LocaleContextValue {
  /** Active locale. */
  locale: UiLocale;
  /** Switches the locale; a code outside the shipped list is ignored. */
  setLocale: (locale: UiLocale) => void;
}

const LocaleContext = createContext<LocaleContextValue>({
  locale: DEFAULT_LOCALE,
  setLocale: () => undefined,
});

/**
 * Provides the active locale.
 *
 * @param props.children - The application.
 * @returns The provider.
 */
export const LocaleProvider = ({ children }: { children: ReactNode }) => {
  const [locale, setLocaleState] = useState<UiLocale>(DEFAULT_LOCALE);
  const value = useMemo<LocaleContextValue>(
    () => ({
      locale,
      setLocale: (next) => {
        if (UI_LOCALES.includes(next)) setLocaleState(next);
      },
    }),
    [locale],
  );
  return (
    <LocaleContext.Provider value={value}>{children}</LocaleContext.Provider>
  );
};

/**
 * Reads the locale context.
 *
 * @returns `{ locale, setLocale }`.
 */
export const useLocale = (): LocaleContextValue => useContext(LocaleContext);

/**
 * Resolves a module's strings for the active locale.
 *
 * @param resolve - The resolver returned by `defineStrings`.
 * @returns The strings of the active locale, with fallbacks.
 */
export const useStrings = <TStrings,>(
  resolve: (locale: UiLocale) => TStrings,
): TStrings => {
  const { locale } = useLocale();
  return useMemo(() => resolve(locale), [resolve, locale]);
};
