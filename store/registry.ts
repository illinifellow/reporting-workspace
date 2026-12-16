/**
 * Registry of store modules: the only list of who owns which slice and which effects run.
 *
 * Domain redux lives in its module (`modules/<name>/reducer.ts`, `sagas/`, `selectors.ts`); a module
 * exposes a `StoreModule` from its `registry.ts` and is listed here once. The root reducer and the
 * root saga are built from this list.
 */
import type { Reducer } from "@reduxjs/toolkit";
import type { ForkEffect } from "redux-saga/effects";
import { userStore } from "@/modules/user/registry";

/** One store module. */
export interface StoreModule {
  /** Owner name, one word. */
  name: string;
  /** Slices by root key. */
  reducers: Record<string, Reducer>;
  /** Watchers the root saga starts. */
  effects: () => ForkEffect[];
}

/** Every store module. */
export const STORE_MODULES: readonly StoreModule[] = [userStore];

/** Every slice reducer by root key; a module's slices are spread in here once. */
export const ROOT_REDUCERS = {
  ...userStore.reducers,
};
