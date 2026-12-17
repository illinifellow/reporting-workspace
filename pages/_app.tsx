/**
 * Application shell: the store, the guard, the theme, the locale and the global styles around every
 * page.
 *
 * The theme starts from what the server rendered (`data-theme`); the store is created once per page
 * load; the service worker that keeps the app shell for offline use is registered once mounted. The
 * global preloader (`modules/boot`) covers every page until it is ready to draw; the
 * sign-in cover (`modules/reauth`) stands over any page whose session lapses; a page that crashes while
 * rendering shows the error plate instead of a blank window (`modules/error/screen`).
 */
import NextApp, { type AppContext, type AppProps } from "next/app";
import Head from "next/head";
import { useEffect, useState } from "react";
import { Provider } from "react-redux";
import { APP_CONFIG } from "@/config";
import { PageBoundary } from "@/modules/error/screen";
import { BootCover } from "@/modules/boot/cover";
import { GuardProvider } from "@/modules/guard/context";
import { LocaleProvider } from "@/modules/i18n";
import { logger } from "@/modules/logger";
import { LeaveGuard } from "@/modules/leave";
import { LeaveConfirm } from "@/modules/leave/confirm";
import { registerServiceWorker } from "@/modules/outbox";
import { ReauthCover } from "@/modules/reauth/cover";
import { SignOutConfirm } from "@/modules/user/signout";
import { migrateLegacyLocalStorage } from "@/modules/storage";
import { THEME_CONFIG, ThemeProvider, themeFromCookie } from "@/modules/theme";
import { pageStore } from "@/store/configureStore";
import "@/pages/styles.scss";
import "@/modules/ohifext/look.scss";

/**
 * Theme the server rendered.
 *
 * @returns The `data-theme` of <html> in the browser, the default during the server render.
 */
const readRenderedTheme = (): string =>
  typeof document === "undefined"
    ? THEME_CONFIG.defaultTheme
    : (document.documentElement.dataset.theme ??
      themeFromCookie(document.cookie));

const App = ({ Component, pageProps }: AppProps) => {
  const [store] = useState(pageStore);
  const [initialTheme] = useState(readRenderedTheme);
  useEffect(() => {
    registerServiceWorker();
    migrateLegacyLocalStorage().catch((error: unknown) =>
      logger.error(
        "storage: earlier local values could not be moved",
        {},
        error,
      ),
    );
  }, []);
  return (
    <Provider store={store}>
      <GuardProvider>
        <ThemeProvider initialTheme={initialTheme}>
          <LocaleProvider>
            <Head>
              <title>{APP_CONFIG.productName}</title>
              <meta
                name={"viewport"}
                content={"width=device-width, initial-scale=1"}
              />
            </Head>
            <PageBoundary>
              <Component {...pageProps} />
            </PageBoundary>
            <BootCover />
            <ReauthCover />
            <LeaveGuard />
            <LeaveConfirm />
            <SignOutConfirm />
          </LocaleProvider>
        </ThemeProvider>
      </GuardProvider>
    </Provider>
  );
};

/**
 * Renders every page per request, so `_document` can read the theme cookie for the first paint (a
 * prerendered page would always start in the default theme, and the CSP allows no inline script to
 * fix it before paint).
 *
 * @param context - App context.
 * @returns The default initial props.
 */
App.getInitialProps = (context: AppContext) => NextApp.getInitialProps(context);

export default App;
