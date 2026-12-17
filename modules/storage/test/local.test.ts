/**
 * @jest-environment node
 */
/**
 * The `local` store of the workspace IndexedDB and the move of earlier `localStorage` values into
 * it. Every window of a browser opens its own connection to one database, so two connections stand
 * for two windows. Breaks if two windows can both claim one key, if a window clears a record another
 * window wrote, if pruning keeps stale or too many rows, or if earlier `localStorage` keys survive
 * a load or lose the remembered person on the way.
 */
import "fake-indexeddb/auto";
import {
  claimLocalKey,
  deleteLocalValue,
  getWorkspaceDatabase,
  migrateLegacyLocalStorage,
  pruneLocalRows,
  readLocalRow,
  writeLocalValue,
} from "@/modules/storage";
import { WorkspaceDatabase } from "@/modules/storage/db";

/** A `Storage` kept in memory, with the key order of insertion. */
class MemoryStorage implements Storage {
  private values = new Map<string, string>();
  get length() {
    return this.values.size;
  }
  clear() {
    this.values.clear();
  }
  getItem(key: string) {
    return this.values.get(key) ?? null;
  }
  key(index: number) {
    return [...this.values.keys()][index] ?? null;
  }
  removeItem(key: string) {
    this.values.delete(key);
  }
  setItem(key: string, value: string) {
    this.values.set(key, value);
  }
}

/**
 * Opens two connections to one database, as two windows do.
 *
 * @param name - Database name.
 * @returns Both connections.
 */
const twoWindows = async (name: string) => {
  const first = await getWorkspaceDatabase(name);
  const second = new WorkspaceDatabase(name);
  await second.open();
  return [first, second] as const;
};

describe("local store across windows", () => {
  it("lets exactly one of two windows claim a key claimed by both at once", async () => {
    const [first, second] = await twoWindows("local-claim");
    const results = await Promise.all([
      claimLocalKey("voice.claim:phrase-1", "phrase-1", first),
      claimLocalKey("voice.claim:phrase-1", "phrase-1", second),
    ]);
    expect(results.filter(Boolean)).toHaveLength(1);
    expect(await claimLocalKey("voice.claim:phrase-1", "x", first)).toBe(false);
    expect(await claimLocalKey("voice.claim:phrase-2", "x", second)).toBe(true);
  });

  it("shows a record one window wrote to the other, and clears it only for its writer", async () => {
    const [first, second] = await twoWindows("local-holder");
    await writeLocalValue("case.holder:a", "family-1", first);
    expect((await readLocalRow("case.holder:a", second))?.value).toBe(
      "family-1",
    );
    await deleteLocalValue("case.holder:a", "family-2", second);
    expect((await readLocalRow("case.holder:a", first))?.value).toBe(
      "family-1",
    );
    await deleteLocalValue("case.holder:a", "family-1", second);
    expect(await readLocalRow("case.holder:a", first)).toBeUndefined();
  });

  it("prunes rows of a prefix older than a moment and beyond the newest kept", async () => {
    const database = await getWorkspaceDatabase("local-prune");
    await database.local.bulkPut([
      { key: "p:old", value: 1, updatedAt: 10 },
      { key: "p:a", value: 1, updatedAt: 100 },
      { key: "p:b", value: 1, updatedAt: 200 },
      { key: "p:c", value: 1, updatedAt: 300 },
      { key: "q:old", value: 1, updatedAt: 10 },
    ]);
    await pruneLocalRows("p:", { olderThan: 50 }, database);
    await pruneLocalRows("p:", { keep: 2 }, database);
    const keys = (await database.local.toArray()).map((row) => row.key).sort();
    expect(keys).toEqual(["p:b", "p:c", "q:old"]);
  });
});

describe("earlier localStorage values", () => {
  const person = {
    displayName: "Ann Lee",
    avatarSeed: "s",
    showLikeness: true,
    tint: 2,
  };

  it("moves the remembered person, removes every earlier key and leaves foreign keys", async () => {
    const database = await getWorkspaceDatabase("legacy-move");
    const storage = new MemoryStorage();
    storage.setItem("lastPerson", JSON.stringify(person));
    storage.setItem("theme", "milk");
    storage.setItem("reporting-workspace.voice.claimed", '["a"]');
    storage.setItem("reporting-workspace.case.holder:c1", "t1");
    storage.setItem("reporting-workspace.case.holder:c2", "t2");
    storage.setItem("loglevel", "WARN");
    const removed = await migrateLegacyLocalStorage(storage, database);
    expect(removed).toHaveLength(5);
    expect(storage.length).toBe(1);
    expect(storage.getItem("loglevel")).toBe("WARN");
    expect((await readLocalRow("user.lastPerson", database))?.value).toEqual(
      person,
    );
    expect(await migrateLegacyLocalStorage(storage, database)).toEqual([]);
  });

  it("keeps a person already in IndexedDB over the earlier one", async () => {
    const database = await getWorkspaceDatabase("legacy-keep");
    await writeLocalValue(
      "user.lastPerson",
      { ...person, displayName: "Newer" },
      database,
    );
    const storage = new MemoryStorage();
    storage.setItem("lastPerson", JSON.stringify(person));
    await migrateLegacyLocalStorage(storage, database);
    expect(storage.getItem("lastPerson")).toBeNull();
    expect(
      (
        (await readLocalRow("user.lastPerson", database))
          ?.value as typeof person
      ).displayName,
    ).toBe("Newer");
  });
});
