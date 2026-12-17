/**
 * Store factory: the root reducer and root saga from the module registry.
 *
 * One store per page load in the browser (and a fresh one per server render). A saga crash is logged
 * before the saga tree stops, since nothing in the tree is left to report it. The store registers
 * its snapshot with the logger, so every browser failure line says what the client held.
 */
import {
  combineReducers,
  configureStore,
  type Middleware,
} from "@reduxjs/toolkit";
import createSagaMiddleware from "redux-saga";
import { all } from "redux-saga/effects";
import { logger, setFailureSnapshot } from "@/modules/logger";
import { createGlideMiddleware } from "@/modules/voice/glide";
import { ROOT_REDUCERS, STORE_MODULES } from "@/store/registry";
import { buildStoreSnapshot } from "@/store/snapshot";
import type { RootState } from "@/store/state";

/** The root reducer: every module's slices. */
export const rootReducer = combineReducers(ROOT_REDUCERS);

/** The root saga: every module's effects. */
function* rootSaga() {
  yield all(STORE_MODULES.flatMap((module) => module.effects()));
}

/** The mark a state line opens with in the console. */
const STATE_LOG_MARK = "⚡️";

/**
 * Prints the whole state once after every action that changed it, in development only: an
 * action that leaves the state as it was prints nothing (reducers are immutable, so a new root
 * identity means something changed somewhere). Silent in production and in tests.
 */
const stateChangeLogger: Middleware<object, RootState> =
  (storeApi) => (next) => (action) => {
    const stateBefore = storeApi.getState();
    const result = next(action);
    const stateAfter = storeApi.getState();
    if (stateAfter !== stateBefore) console.log(STATE_LOG_MARK, stateAfter);
    return result;
  };

/** Whether the state logger runs: a development build in the browser. */
const logsStateChanges =
  process.env.NODE_ENV === "development" && typeof window !== "undefined";

/**
 * Creates a store with its saga runtime started.
 *
 * @param preloadedState - Optional initial state (tests).
 * @returns The store, registered as the source of the failure snapshot.
 */
export const createStore = (preloadedState?: Partial<RootState>) => {
  const sagaMiddleware = createSagaMiddleware({
    onError: (error) => logger.error("saga crashed", {}, error),
  });
  const glideMiddleware = createGlideMiddleware(rootReducer);
  const store = configureStore({
    reducer: rootReducer,
    preloadedState,
    middleware: (getDefaultMiddleware) =>
      getDefaultMiddleware({ thunk: false }).concat(
        logsStateChanges
          ? [glideMiddleware, sagaMiddleware, stateChangeLogger]
          : [glideMiddleware, sagaMiddleware],
      ),
  });
  sagaMiddleware.run(rootSaga);
  setFailureSnapshot(() => buildStoreSnapshot(store.getState()));
  return store;
};

/** The store type. */
export type AppStore = ReturnType<typeof createStore>;

declare global {
  interface Window {
    /** The browser page's store, made on first use. */
    __reportingWorkspaceStore?: AppStore;
  }
}

/**
 * The store of this page. In the browser it is made once and returned again, kept on `window` so a
 * hot reload that evaluates this module anew still finds it: React's development mode calls a state
 * initializer twice and a hot reload remounts the app, and a second store would run every saga a
 * second time (two journal drains; every mirrored key image inserted once per store). On the server
 * each render gets its own store.
 *
 * @returns The page's store.
 */
export const pageStore = (): AppStore => {
  if (typeof window === "undefined") return createStore();
  window.__reportingWorkspaceStore ??= createStore();
  return window.__reportingWorkspaceStore;
};

/** The dispatch type. */
export type AppDispatch = AppStore["dispatch"];
