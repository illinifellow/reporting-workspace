/**
 * @file The notices module in the store: its slice and the saga that runs each notice.
 */
import { takeEvery } from "redux-saga/effects";
import { noticesActions, noticesSlice } from "@/modules/notices/reducer";
import { runNotice } from "@/modules/notices/sagas";
import type { StoreModule } from "@/store/registry";

/** The notices module's store entry: its slice and the saga that runs each notice. */
export const noticesStore = {
  name: "notices",
  reducers: { notices: noticesSlice.reducer },
  effects: () => [takeEvery(noticesActions.SHOW.type, runNotice)],
} satisfies StoreModule;
