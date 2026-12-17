/**
 * Renders a component inside a real store (every module's slices and sagas), the guard, the locale
 * and the hover-hint providers, so a test drives the same wiring the page does.
 */
import { render } from "@testing-library/react";
import type { ReactElement } from "react";
import { Provider } from "react-redux";
import { HoverHintProvider } from "@/components/hoverHint";
import { GuardProvider } from "@/modules/guard/context";
import { LocaleProvider } from "@/modules/i18n";
import { createStore, type AppStore } from "@/store/configureStore";

/**
 * @param element - What to render.
 * @param store - A store to reuse (a fresh one by default).
 * @returns The render result and the store.
 */
export const renderWithStore = (
  element: ReactElement,
  store: AppStore = createStore(),
) => ({
  store,
  ...render(
    <Provider store={store}>
      <GuardProvider>
        <LocaleProvider>
          <HoverHintProvider>{element}</HoverHintProvider>
        </LocaleProvider>
      </GuardProvider>
    </Provider>,
  ),
});
