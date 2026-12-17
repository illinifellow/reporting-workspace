/**
 * Registry of store modules: the only list of who owns which slice and which effects run.
 *
 * Domain redux lives in its module (`modules/<name>/reducer.ts`, `sagas/`, `selectors.ts`); a module
 * exposes a `StoreModule` from its `registry.ts` and is listed here once. The root reducer and the
 * root saga are built from this list.
 */
import type { Reducer } from "@reduxjs/toolkit";
import type { ForkEffect } from "redux-saga/effects";
import { assistStore } from "@/modules/assist/registry";
import { attentionStore } from "@/modules/attention/registry";
import { bootStore } from "@/modules/boot/registry";
import { caseStore } from "@/modules/case/registry";
import { chunkStore } from "@/modules/chunk/registry";
import { commandStore } from "@/modules/command/registry";
import { viewerStore } from "@/modules/ohifext/registry";
import { historyStore } from "@/modules/history/registry";
import { keyImageStore } from "@/modules/keyimage/registry";
import { lateralityStore } from "@/modules/laterality/registry";
import { noticesStore } from "@/modules/notices/registry";
import { outboxStore } from "@/modules/outbox/registry";
import { patientStore } from "@/modules/patient/registry";
import { reportStore } from "@/modules/report/registry";
import { settingsStore } from "@/modules/settings/registry";
import { shortcutsStore } from "@/modules/shortcuts/registry";
import { stateSyncStore } from "@/modules/statesync/registry";
import { statsStore } from "@/modules/stats/registry";
import { statusStore } from "@/modules/status/registry";
import { trackerStore } from "@/modules/tracker/registry";
import { userStore } from "@/modules/user/registry";
import { winsyncStore } from "@/modules/winsync/registry";
import { voiceStore } from "@/modules/voice/registry";
import { uimapStore } from "@/modules/uimap/registry";
import { worklistStore } from "@/modules/worklist/registry";
import { workstationStore } from "@/modules/workstation/registry";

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
export const STORE_MODULES: readonly StoreModule[] = [
  bootStore,
  userStore,
  workstationStore,
  attentionStore,
  caseStore,
  viewerStore,
  commandStore,
  statusStore,
  noticesStore,
  outboxStore,
  settingsStore,
  shortcutsStore,
  winsyncStore,
  worklistStore,
  patientStore,
  reportStore,
  keyImageStore,
  assistStore,
  lateralityStore,
  historyStore,
  trackerStore,
  statsStore,
  chunkStore,
  stateSyncStore,
  voiceStore,
  uimapStore,
];

/** Every slice reducer by root key; a module's slices are spread in here once. */
export const ROOT_REDUCERS = {
  ...bootStore.reducers,
  ...userStore.reducers,
  ...workstationStore.reducers,
  ...attentionStore.reducers,
  ...caseStore.reducers,
  ...viewerStore.reducers,
  ...commandStore.reducers,
  ...statusStore.reducers,
  ...noticesStore.reducers,
  ...outboxStore.reducers,
  ...settingsStore.reducers,
  ...shortcutsStore.reducers,
  ...winsyncStore.reducers,
  ...worklistStore.reducers,
  ...patientStore.reducers,
  ...reportStore.reducers,
  ...keyImageStore.reducers,
  ...assistStore.reducers,
  ...lateralityStore.reducers,
  ...historyStore.reducers,
  ...statsStore.reducers,
  ...stateSyncStore.reducers,
  ...voiceStore.reducers,
  ...uimapStore.reducers,
};
