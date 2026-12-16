/**
 * The workstation's IndexedDB database (Dexie), versioned.
 *
 * Stores:
 * - `settings` — one row per setting key (`theme`, later the synced `user_state` keys);
 * - `meta` — bookkeeping rows (the stored epoch);
 * - `reportDrafts` — per case, the report text typed since the last saved version and the version it
 *   grew from (version 2);
 * - `keyImageOutbox` — captured key images waiting for their upload, with their bytes (version 2);
 * - `readingIntervals` — intervals of active reading waiting to reach the server (version 3).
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

/** An interval of active reading waiting for `POST /api/reading-intervals`. */
export interface ReadingIntervalRow {
  /** UUIDv7 (the server ignores a repeat). */
  id: string;
  caseId: string;
  startedAt: string;
  endedAt: string;
  activeMs: number;
}

/** Id of the meta row holding the stored epoch. */
const EPOCH_ROW_ID = "epoch";

/** The database class: one property per store. */
export class WorkspaceDatabase extends Dexie {
  settings!: Table<SettingRow, string>;
  meta!: Table<MetaRow, string>;
  reportDrafts!: Table<ReportDraftRow, string>;
  keyImageOutbox!: Table<KeyImageOutboxRow, string>;
  readingIntervals!: Table<ReadingIntervalRow, string>;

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
          database.readingIntervals,
        ],
        async () => {
          await database.settings.clear();
          await database.reportDrafts.clear();
          await database.keyImageOutbox.clear();
          await database.readingIntervals.clear();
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
