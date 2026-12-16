/**
 * Store factory: the root reducer and root saga from the module registry.
 *
 * One store per page load in the browser (and a fresh one per server render). A saga crash is logged
 * before the saga tree stops, since nothing in the tree is left to report it.
 */
import { combineReducers, configureStore } from "@reduxjs/toolkit";
import createSagaMiddleware from "redux-saga";
import { all } from "redux-saga/effects";
import { logger } from "@/modules/logger";
import { ROOT_REDUCERS, STORE_MODULES } from "@/store/registry";
import type { RootState } from "@/store/state";

/** The root reducer: every module's slices. */
export const rootReducer = combineReducers(ROOT_REDUCERS);

/** The root saga: every module's effects. */
function* rootSaga() {
  yield all(STORE_MODULES.flatMap((module) => module.effects()));
}

/**
 * Creates a store with its saga runtime started.
 *
 * @param preloadedState - Optional initial state (tests).
 * @returns The store.
 */
export const createStore = (preloadedState?: Partial<RootState>) => {
  const sagaMiddleware = createSagaMiddleware({
    onError: (error) => logger.error("saga crashed", {}, error),
  });
  const store = configureStore({
    reducer: rootReducer,
    preloadedState,
    middleware: (getDefaultMiddleware) =>
      getDefaultMiddleware({ thunk: false }).concat(sagaMiddleware),
  });
  sagaMiddleware.run(rootSaga);
  return store;
};

/** The store type. */
export type AppStore = ReturnType<typeof createStore>;

/** The dispatch type. */
export type AppDispatch = AppStore["dispatch"];
