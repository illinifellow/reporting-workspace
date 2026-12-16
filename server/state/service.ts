/**
 * Per-user key/value state mirrored from the browser (settings, layouts, history).
 *
 * One row per key with a revision. A change carries the revision it was made from: it applies when
 * that is still the stored revision (any revision for a key not stored, e.g. after a settings reset)
 * and the revision grows by one; otherwise the
 * change is stale and the answer carries the stored value and when it was written, so the client
 * keeps the newer of the two (`modules/statesync`).
 * A change whose value already equals the stored one counts as applied without a write, so a
 * replayed queue never doubles anything and never reports a false conflict.
 */
import { and, asc, eq, inArray } from "drizzle-orm";
import { isDeepStrictEqual } from "node:util";
import type { Database } from "@/server/db";
import { userState } from "@/server/db/schema";

/** One stored key. */
export interface StateEntry {
  key: string;
  value: unknown;
  revision: number;
  updatedAt: Date;
}

/** One change from the client queue. */
export interface StateChange {
  /** Change id from the client queue, echoed back. */
  id: string;
  key: string;
  value: unknown;
  /** Revision the change was made from; 0 for a key the client has never seen stored. */
  baseRevision: number;
}

/** Outcome of one change. */
export type StateChangeResult =
  | { id: string; key: string; status: "applied"; revision: number }
  | {
      id: string;
      key: string;
      status: "stale";
      revision: number;
      value: unknown;
      /** When the stored value was written, so the client can tell the newer of two changes. */
      updatedAt: Date;
    };

/**
 * Every key of a user.
 *
 * @param database - Database.
 * @param userId - Session user.
 * @returns Entries ordered by key.
 */
export const readState = (
  database: Database,
  userId: string,
): Promise<StateEntry[]> =>
  database
    .select({
      key: userState.key,
      value: userState.value,
      revision: userState.revision,
      updatedAt: userState.updatedAt,
    })
    .from(userState)
    .where(eq(userState.userId, userId))
    .orderBy(asc(userState.key));

/**
 * Applies a queue of changes in order, in one transaction.
 *
 * @param database - Database.
 * @param userId - Session user.
 * @param changes - Changes in queue order; later changes of one key see earlier ones.
 * @param now - Current time.
 * @returns One result per change, in order.
 */
export const applyStateChanges = (
  database: Database,
  userId: string,
  changes: StateChange[],
  now: Date,
): Promise<StateChangeResult[]> =>
  database.transaction(async (transaction) => {
    const keys = [...new Set(changes.map((change) => change.key))];
    const rows = await transaction
      .select({
        key: userState.key,
        value: userState.value,
        revision: userState.revision,
        updatedAt: userState.updatedAt,
      })
      .from(userState)
      .where(and(eq(userState.userId, userId), inArray(userState.key, keys)))
      .for("update");
    const current = new Map(rows.map((row) => [row.key, row]));
    const results: StateChangeResult[] = [];
    for (const change of changes) {
      const stored = current.get(change.key);
      if (stored && isDeepStrictEqual(stored.value, change.value)) {
        results.push({
          id: change.id,
          key: change.key,
          status: "applied",
          revision: stored.revision,
        });
        continue;
      }
      if (stored && stored.revision !== change.baseRevision) {
        results.push({
          id: change.id,
          key: change.key,
          status: "stale",
          revision: stored.revision,
          value: stored.value,
          updatedAt: stored.updatedAt,
        });
        continue;
      }
      const revision = (stored?.revision ?? 0) + 1;
      await transaction
        .insert(userState)
        .values({
          userId,
          key: change.key,
          value: change.value,
          revision,
          updatedAt: now,
        })
        .onConflictDoUpdate({
          target: [userState.userId, userState.key],
          set: { value: change.value, revision, updatedAt: now },
        });
      current.set(change.key, {
        key: change.key,
        value: change.value,
        revision,
        updatedAt: now,
      });
      results.push({
        id: change.id,
        key: change.key,
        status: "applied",
        revision,
      });
    }
    return results;
  });
