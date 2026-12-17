/**
 * The workstation's IndexedDB database (Dexie), versioned.
 *
 * Stores:
 * - `settings` — one row per setting key (`theme`, later the synced `user_state` keys);
 * - `meta` — bookkeeping rows (the stored epoch);
 * - `reportDrafts` — per case, the report text typed since the last saved version and the version it
 *   grew from (version 2);
 * - `keyImageOutbox` — captured key images waiting for their upload, with their bytes (version 2);
 * - `outbox` — the outbound journal: every write the client makes, in order, until the server has it
 *   (version 4; the reading intervals version 3 kept in `readingIntervals` move into it);
 * - `local` — small values of this browser shared by its windows and never sent to the server (the
 *   last signed-in person, the window family editing a case, the voice phrases already carried out),
 *   one row per key (version 5).
 * Schema changes add a Dexie version below with an upgrade, so data written by every earlier version
 * opens cleanly. Raising `epoch` in `config.yaml` wipes every store once (an origin-wide reset).
 */
import Dexie, { type Table } from "dexie";
import { z } from "zod";
import { parseConfig } from "@/config";
import rawStorageConfig from "@/modules/storage/config.yaml";

/** Validated storage config. */
const STORAGE_CONFIG = parseConfig(
  z
    .object({ databaseName: z.string().min(1), epoch: z.number().int().min(1) })
    .strict(),
  rawStorageConfig,
  "modules/storage/config.yaml",
);

/** A setting row. */
export interface SettingRow {
  key: string;
  value: unknown;
  updatedAt: number;
}

/** A value of this browser kept in the `local` store. */
export interface LocalRow {
  key: string;
  value: unknown;
  /** When the row was written (ms since the epoch); rows are pruned by it. */
  updatedAt: number;
}

/** A bookkeeping row. */
export interface MetaRow {
  id: string;
  value: number;
}

/** Unsaved report text of one case. */
export interface ReportDraftRow {
  caseId: string;
  /** The server version the text grew from. */
  baseSeq: number;
  /** Dataset epoch the base version belongs to. */
  epoch: number;
  /** ProseMirror JSON. */
  document: unknown;
  updatedAt: number;
}

/** A key image waiting for its upload. */
export interface KeyImageOutboxRow {
  /** The key image's UUIDv7. */
  id: string;
  caseId: string;
  mime: "image/webp" | "image/png";
  bytes: Blob;
  /** Capture facts sent with the upload. */
  meta: unknown;
  createdAt: number;
}

/** An interval of active reading as version 3 queued it (read once, by the version 4 upgrade). */
interface ReadingIntervalRow {
  id: string;
  caseId: string;
  startedAt: string;
  endedAt: string;
  activeMs: number;
}

/** State of an outbound journal row. */
export type OutboxRowState = "waiting" | "sending" | "failed";

/** Why the server did not take a journal row (kept for the sync centre). */
export interface OutboxRowError {
  /** HTTP status, `0` when no answer came. */
  status: number;
  /** Error code of the contract, or `null`. */
  code: string | null;
  requestId: string | null;
}

/** One write in the outbound journal. */
export interface OutboxRow {
  /** Auto-incremented position: the journal is sent in this order. */
  seq?: number;
  /** UUIDv7 identity of the write (also its default Idempotency-Key). */
  id: string;
  /** Writes of one lane go strictly in order; a refused write holds the rest of its lane back. */
  lane: string;
  /** What the write is, as a copy key (`report.version`, `report.sign`, `settings.state`…). */
  kind: string;
  /** Case the write belongs to, or `null`. */
  caseId: string | null;
  /** What the reader knows the case by (its accession), or `null`. */
  subject: string | null;
  /** Dataset epoch the write belongs to, or `null` for writes outside the dataset. */
  epoch: number | null;
  /** A later write with the same key replaces this one while it waits or failed. */
  supersedeKey: string | null;
  /**
   * Numbers the sync centre names the write by (`minutes` of reading time); absent in rows of
   * earlier versions.
   */
  detail?: Record<string, number> | null;
  request: {
    path: string;
    method: "POST" | "PUT" | "PATCH" | "DELETE";
    body: unknown;
    idempotencyKey: string;
  };
  state: OutboxRowState;
  attempts: number;
  createdAt: number;
  lastAttemptAt: number | null;
  error: OutboxRowError | null;
}

/** Lane and kind of reading-interval writes (the tracker's, and the version 4 upgrade's). */
export const READING_INTERVALS_LANE = "tracker.intervals";

/** Route reading intervals are sent to. */
export const READING_INTERVALS_PATH = "/api/reading-intervals";

/** Id of the meta row holding the stored epoch. */
const EPOCH_ROW_ID = "epoch";

/** The database class: one property per store. */
export class WorkspaceDatabase extends Dexie {
  settings!: Table<SettingRow, string>;
  meta!: Table<MetaRow, string>;
  reportDrafts!: Table<ReportDraftRow, string>;
  keyImageOutbox!: Table<KeyImageOutboxRow, string>;
  outbox!: Table<OutboxRow, number>;
  local!: Table<LocalRow, string>;

  /**
   * @param name - Database name (tests pass their own).
   */
  constructor(name: string = STORAGE_CONFIG.databaseName) {
    super(name);
    this.version(1).stores({ settings: "key", meta: "id" });
    this.version(2).stores({
      reportDrafts: "caseId",
      keyImageOutbox: "id, caseId",
    });
    this.version(3).stores({ readingIntervals: "id" });
    this.version(4)
      .stores({ outbox: "++seq, id, lane", readingIntervals: null })
      .upgrade(async (transaction) => {
        const intervals: ReadingIntervalRow[] = await transaction
          .table("readingIntervals")
          .orderBy("id")
          .toArray();
        await transaction.table("outbox").bulkAdd(
          intervals.map((interval): OutboxRow => ({
            id: interval.id,
            lane: READING_INTERVALS_LANE,
            kind: READING_INTERVALS_LANE,
            caseId: interval.caseId,
            subject: null,
            epoch: null,
            supersedeKey: null,
            request: {
              path: READING_INTERVALS_PATH,
              method: "POST",
              body: { intervals: [interval] },
              idempotencyKey: `reading-interval-${interval.id}`,
            },
            state: "waiting",
            attempts: 0,
            createdAt: Date.parse(interval.endedAt) || Date.now(),
            lastAttemptAt: null,
            error: null,
          })),
        );
      });
    this.version(5).stores({ local: "key, updatedAt" });
  }
}

let openDatabase: Promise<WorkspaceDatabase> | null = null;

/**
 * Tells whether IndexedDB exists here (it does not during server rendering).
 *
 * @returns True in a browser with IndexedDB.
 */
export const isIndexedDbAvailable = (): boolean =>
  typeof indexedDB !== "undefined";

/**
 * Opens the database once, applying an epoch wipe when the config's epoch is newer than the stored.
 *
 * @param name - Database name override (tests).
 * @returns The open database.
 */
export const getWorkspaceDatabase = (
  name?: string,
): Promise<WorkspaceDatabase> => {
  if (openDatabase && !name) return openDatabase;
  const opening = (async () => {
    const database = new WorkspaceDatabase(name);
    await database.open();
    const stored = await database.meta.get(EPOCH_ROW_ID);
    if ((stored?.value ?? 0) < STORAGE_CONFIG.epoch) {
      await database.transaction(
        "rw",
        [
          database.settings,
          database.meta,
          database.reportDrafts,
          database.keyImageOutbox,
          database.outbox,
          database.local,
        ],
        async () => {
          await database.settings.clear();
          await database.reportDrafts.clear();
          await database.keyImageOutbox.clear();
          await database.outbox.clear();
          await database.local.clear();
          await database.meta.put({
            id: EPOCH_ROW_ID,
            value: STORAGE_CONFIG.epoch,
          });
        },
      );
    }
    return database;
  })();
  if (!name) openDatabase = opening;
  return opening;
};

/**
 * Reads a setting.
 *
 * @param key - Setting key.
 * @param database - Database (defaults to the workspace one).
 * @returns The stored value, or `undefined`.
 */
export const readSetting = async (
  key: string,
  database?: WorkspaceDatabase,
): Promise<unknown> => {
  const target = database ?? (await getWorkspaceDatabase());
  return (await target.settings.get(key))?.value;
};

/**
 * Writes a setting.
 *
 * @param key - Setting key.
 * @param value - Structured-cloneable value.
 * @param database - Database (defaults to the workspace one).
 */
export const writeSetting = async (
  key: string,
  value: unknown,
  database?: WorkspaceDatabase,
): Promise<void> => {
  const target = database ?? (await getWorkspaceDatabase());
  await target.settings.put({ key, value, updatedAt: Date.now() });
};

/**
 * Forgets settings.
 *
 * @param keys - Setting keys.
 * @param database - Database (defaults to the workspace one).
 */
export const deleteSettings = async (
  keys: string[],
  database?: WorkspaceDatabase,
): Promise<void> => {
  const target = database ?? (await getWorkspaceDatabase());
  await target.settings.bulkDelete(keys);
};

/**
 * Reads a value of this browser.
 *
 * @param key - Row key.
 * @param database - Database (defaults to the workspace one).
 * @returns The stored row, or `undefined`.
 */
export const readLocalRow = async (
  key: string,
  database?: WorkspaceDatabase,
): Promise<LocalRow | undefined> => {
  const target = database ?? (await getWorkspaceDatabase());
  return target.local.get(key);
};

/**
 * Writes a value of this browser, replacing the row of the key.
 *
 * @param key - Row key.
 * @param value - Structured-cloneable value.
 * @param database - Database (defaults to the workspace one).
 */
export const writeLocalValue = async (
  key: string,
  value: unknown,
  database?: WorkspaceDatabase,
): Promise<void> => {
  const target = database ?? (await getWorkspaceDatabase());
  await target.local.put({ key, value, updatedAt: Date.now() });
};

/**
 * Deletes a value of this browser; with `expected`, only while the stored value still equals it
 * (checked and deleted in one transaction, so a value another window wrote meanwhile stays).
 *
 * @param key - Row key.
 * @param expected - The value the row must hold to be deleted; omitted deletes it whatever it holds.
 * @param database - Database (defaults to the workspace one).
 */
export const deleteLocalValue = async (
  key: string,
  expected?: string | number | boolean,
  database?: WorkspaceDatabase,
): Promise<void> => {
  const target = database ?? (await getWorkspaceDatabase());
  await target.transaction("rw", target.local, async () => {
    if (
      expected !== undefined &&
      (await target.local.get(key))?.value !== expected
    )
      return;
    await target.local.delete(key);
  });
};

/**
 * Writes a value only when the key holds none yet. The check and the write are one IndexedDB
 * transaction, so of several windows claiming one key at once exactly one succeeds.
 *
 * @param key - Row key.
 * @param value - Structured-cloneable value.
 * @param database - Database (defaults to the workspace one).
 * @returns True when this call wrote the row; false when the key was taken before.
 */
export const claimLocalKey = async (
  key: string,
  value: unknown,
  database?: WorkspaceDatabase,
): Promise<boolean> => {
  const target = database ?? (await getWorkspaceDatabase());
  return target.transaction("rw", target.local, async () => {
    if (await target.local.get(key)) return false;
    await target.local.add({ key, value, updatedAt: Date.now() });
    return true;
  });
};

/**
 * Prunes the rows whose key starts with a prefix: rows written before `olderThan`, then all but the
 * `keep` newest.
 *
 * @param prefix - Key prefix of the rows.
 * @param limits - `keep`: how many newest rows stay; `olderThan`: rows written before this moment
 *   (ms since the epoch) go. Either may be omitted.
 * @param database - Database (defaults to the workspace one).
 */
export const pruneLocalRows = async (
  prefix: string,
  limits: { keep?: number; olderThan?: number },
  database?: WorkspaceDatabase,
): Promise<void> => {
  const target = database ?? (await getWorkspaceDatabase());
  await target.transaction("rw", target.local, async () => {
    const rows = await target.local.where("key").startsWith(prefix).toArray();
    const newestFirst = rows.sort(
      (left, right) => right.updatedAt - left.updatedAt,
    );
    const doomed = newestFirst.filter(
      (row, index) =>
        (limits.olderThan !== undefined && row.updatedAt < limits.olderThan) ||
        (limits.keep !== undefined && index >= limits.keep),
    );
    await target.local.bulkDelete(doomed.map((row) => row.key));
  });
};
