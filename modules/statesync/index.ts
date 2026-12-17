/**
 * @file statesync — keeps the keys this computer stores in IndexedDB (settings, layout, shortcuts,
 * worklist view) in line with the server's `user_state`, versioned and safe in both directions.
 *
 * VERSIONED. Each key carries the server revision this computer last saw (`revision:<key>`) and the
 * moment it last changed here (`changedAt:<key>`). A write goes to the server through the outbound
 * journal from that revision ({@link queueStateChangeSaga}); the server applies it only from the
 * revision it holds, else answers `stale` with its own value and time.
 *
 * HYDRATED BEFORE USE. At start (`modules/statesync/sagas` `hydrateSaga`), before any module reads
 * a synced key: a key the server holds and this computer has no change waiting for is taken from
 * the server, so an empty browser never overwrites the server; a key only this computer holds is
 * sent up; a key with a change waiting goes out from its revision. Without a connection the local
 * values stand.
 *
 * KEPT IN STEP. While the app runs the keys are read from the server again when the window gains
 * focus, becomes visible or the network returns: a key another computer changed is taken and its
 * module reads it again; a key the server no longer holds (a settings reset) is forgotten here.
 *
 * CONFLICTS. A stale answer is a change made on two computers: the key is merged field by field
 * against the server value this computer last held (`base:<key>`, `modules/statesync/merge.ts`);
 * fields changed on one side keep that change, a field changed on both takes the later one by time
 * (a tie goes to the server), the losing value is kept in the key's history (`history:<key>`), and a
 * notice says what happened.
 */
import { call, put } from "redux-saga/effects";
import { uuidv7 } from "@/modules/keyimage/uuid";
import { appendWrite, outboxActions } from "@/modules/outbox";
import { STATESYNC_CONFIG } from "@/modules/statesync/config";
import { readSetting, writeSetting } from "@/modules/storage";

/** Journal lane and kind of `user_state` changes. */
export const STATE_WRITE_KIND = "settings.state";

/** Route the journal sends `user_state` changes to. */
export const STATE_BATCH_PATH = "/api/state/batch";

/** Route of every `user_state` key of the user. */
export const STATE_PATH = "/api/state";

/**
 * @param key - A synced key.
 * @returns The IndexedDB key of the server revision this computer's value grew from.
 */
export const revisionKeyOf = (key: string): string => `revision:${key}`;

/**
 * @param key - A synced key.
 * @returns The IndexedDB key of when the value last changed on this computer (epoch ms).
 */
export const changedAtKeyOf = (key: string): string => `changedAt:${key}`;

/**
 * @param key - A synced key.
 * @returns The IndexedDB key of the values a conflict set aside, newest first.
 */
export const historyKeyOf = (key: string): string => `history:${key}`;

/**
 * @param key - A synced key.
 * @returns The IndexedDB key of the server value this computer last held (the base of a per-field
 *   merge when another computer changed the key meanwhile).
 */
export const baseKeyOf = (key: string): string => `base:${key}`;

/**
 * @param key - A key.
 * @returns Whether `modules/statesync/config.yaml` lists it as synced.
 */
export const isSyncedKey = (key: string): boolean =>
  STATESYNC_CONFIG.keys.includes(key);

/**
 * Hands a changed key to the outbound journal, from the server revision this computer holds (a newer
 * change of the key replaces one still waiting).
 *
 * @param key - A synced key.
 * @param value - Its new value.
 * @throws When the key is not listed as synced.
 */
export function* queueStateChangeSaga(key: string, value: unknown) {
  if (!isSyncedKey(key))
    throw new Error(
      `[statesync] ${key} is not listed in modules/statesync/config.yaml`,
    );
  const revision: unknown = yield call(readSetting, revisionKeyOf(key));
  yield call(appendWrite, {
    lane: STATE_WRITE_KIND,
    kind: STATE_WRITE_KIND,
    epoch: null,
    supersedeKey: key,
    request: {
      path: STATE_BATCH_PATH,
      method: "POST",
      body: {
        changes: [
          {
            id: uuidv7(),
            key,
            value,
            baseRevision: typeof revision === "number" ? revision : 0,
          },
        ],
      },
    },
  });
  yield put(outboxActions.KICK());
}

/**
 * Stores a synced key on this computer and sends it to the server: the value, the moment it changed
 * here, then the journal write.
 *
 * @param key - A synced key.
 * @param value - Its new value.
 */
export function* writeSyncedSaga(key: string, value: unknown) {
  yield call(writeSetting, key, value);
  yield call(writeSetting, changedAtKeyOf(key), Date.now());
  yield call(queueStateChangeSaga, key, value);
}
