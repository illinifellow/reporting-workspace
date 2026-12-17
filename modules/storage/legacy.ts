/**
 * Carries the values earlier versions kept in `localStorage` into IndexedDB and removes the old
 * keys (list in `legacy.yaml`). Runs once per page load; a key that is gone already costs nothing.
 */
import { z } from "zod";
import { parseConfig } from "@/config";
import {
  getWorkspaceDatabase,
  type WorkspaceDatabase,
} from "@/modules/storage/db";
import rawLegacyConfig from "@/modules/storage/legacy.yaml";

/** Validated list of the earlier keys. */
const LEGACY_CONFIG = parseConfig(
  z
    .object({
      move: z.record(z.string().min(1), z.string().min(1)),
      drop: z.array(z.string().min(1)),
      dropPrefixes: z.array(z.string().min(1)),
    })
    .strict(),
  rawLegacyConfig,
  "modules/storage/legacy.yaml",
);

/**
 * Moves the earlier `localStorage` values into the `local` store (a row already there wins) and
 * removes every earlier key.
 *
 * @param storage - The storage to clear (defaults to `localStorage`; tests pass their own).
 * @param database - Database (defaults to the workspace one).
 * @returns The removed keys.
 * @throws When IndexedDB refuses the write; the earlier keys then stay for the next load.
 */
export const migrateLegacyLocalStorage = async (
  storage: Storage = globalThis.localStorage,
  database?: WorkspaceDatabase,
): Promise<string[]> => {
  const keys = Array.from({ length: storage.length }, (_, index) =>
    storage.key(index),
  ).filter((key): key is string => key !== null);
  const moved = keys.filter((key) => key in LEGACY_CONFIG.move);
  const dropped = keys.filter(
    (key) =>
      LEGACY_CONFIG.drop.includes(key) ||
      LEGACY_CONFIG.dropPrefixes.some((prefix) => key.startsWith(prefix)),
  );
  if (!moved.length && !dropped.length) return [];
  const target = database ?? (await getWorkspaceDatabase());
  for (const key of moved) {
    const rowKey = LEGACY_CONFIG.move[key];
    let value: unknown;
    try {
      value = JSON.parse(storage.getItem(key) ?? "null");
    } catch {
      value = null;
    }
    if (value !== null)
      await target.transaction("rw", target.local, async () => {
        if (!(await target.local.get(rowKey)))
          await target.local.put({ key: rowKey, value, updatedAt: Date.now() });
      });
  }
  const removed = [...moved, ...dropped];
  removed.forEach((key) => storage.removeItem(key));
  return removed;
};
