/**
 * The outbound journal in IndexedDB: every write the client makes, in the order it was made, until
 * the server has it.
 *
 * A write belongs to a lane (one case, or one kind of state); writes of one lane go strictly in
 * order, lanes go independently. A write with a `supersedeKey` replaces every earlier write of its
 * lane with that key that is waiting or failed (a newer report text, a newer value of a setting):
 * the replaced ones leave and the new one joins the end of the lane. A write being sent is never
 * replaced.
 */
import {
  getWorkspaceDatabase,
  type OutboxRow,
  type WorkspaceDatabase,
} from "@/modules/storage";
import { uuidv7 } from "@/modules/keyimage/uuid";

/** What a module hands the journal. */
export interface OutboxWrite {
  lane: string;
  kind: string;
  caseId?: string | null;
  subject?: string | null;
  epoch: number | null;
  supersedeKey?: string | null;
  /** Numbers the sync centre names the write by (`minutes` of reading time). */
  detail?: Record<string, number> | null;
  request: {
    path: string;
    method: OutboxRow["request"]["method"];
    body: unknown;
    /** Defaults to the write's id. */
    idempotencyKey?: string;
  };
}

/** What the store, the sync centre and the waiting sagas see of a row: everything but the body. */
export type OutboxItem = Omit<OutboxRow, "request" | "seq"> & {
  seq: number;
  path: string;
};

/**
 * Drops the body of a row (key image bytes and report documents stay out of the store).
 *
 * @param row - A stored row.
 * @returns Its item.
 */
export const toItem = ({ request, seq, ...row }: OutboxRow): OutboxItem => ({
  ...row,
  seq: seq ?? 0,
  path: request.path,
});

/**
 * @param database - Database override (tests).
 * @returns The database.
 */
const open = (database?: WorkspaceDatabase): Promise<WorkspaceDatabase> =>
  database ? Promise.resolve(database) : getWorkspaceDatabase();

/**
 * Appends a write, replacing the earlier waiting or failed writes it supersedes.
 *
 * @param write - The write.
 * @param database - Database override (tests).
 * @returns The stored row with its position.
 */
export const appendWrite = async (
  write: OutboxWrite,
  database?: WorkspaceDatabase,
): Promise<OutboxRow> => {
  const target = await open(database);
  const id = uuidv7();
  const row: OutboxRow = {
    id,
    lane: write.lane,
    kind: write.kind,
    caseId: write.caseId ?? null,
    subject: write.subject ?? null,
    epoch: write.epoch,
    supersedeKey: write.supersedeKey ?? null,
    detail: write.detail ?? null,
    request: {
      ...write.request,
      idempotencyKey: write.request.idempotencyKey ?? id,
    },
    state: "waiting",
    attempts: 0,
    createdAt: Date.now(),
    lastAttemptAt: null,
    error: null,
  };
  // Dexie promises only inside the transaction (a transpiled `await` would let it commit early).
  return target.transaction("rw", target.outbox, () =>
    target.outbox
      .where("lane")
      .equals(row.lane)
      .filter(
        (stored) =>
          row.supersedeKey !== null &&
          stored.supersedeKey === row.supersedeKey &&
          stored.state !== "sending",
      )
      .delete()
      .then(() => target.outbox.add(row))
      .then((seq) => ({ ...row, seq })),
  );
};

/**
 * Reads the journal in sending order.
 *
 * @param database - Database override (tests).
 * @returns Every row.
 */
export const listRows = async (
  database?: WorkspaceDatabase,
): Promise<OutboxRow[]> =>
  (await open(database)).outbox.orderBy("seq").toArray();

/**
 * Changes one row.
 *
 * @param seq - The row's position.
 * @param changes - Fields to set.
 * @param database - Database override (tests).
 */
export const updateRow = async (
  seq: number,
  changes: Partial<OutboxRow>,
  database?: WorkspaceDatabase,
): Promise<void> => {
  await (await open(database)).outbox.update(seq, changes);
};

/**
 * Removes one row.
 *
 * @param seq - The row's position.
 * @param database - Database override (tests).
 */
export const removeRow = async (
  seq: number,
  database?: WorkspaceDatabase,
): Promise<void> => {
  await (await open(database)).outbox.delete(seq);
};

/**
 * Removes the rows of a dataset that no longer exists.
 *
 * @param epoch - The stale epoch: rows of this epoch and older leave.
 * @param database - Database override (tests).
 * @returns The removed rows.
 */
export const dropEpoch = async (
  epoch: number,
  database?: WorkspaceDatabase,
): Promise<OutboxRow[]> => {
  const target = await open(database);
  return target.transaction("rw", target.outbox, () =>
    target.outbox
      .filter((row) => row.epoch !== null && row.epoch <= epoch)
      .toArray()
      .then((stale) =>
        target.outbox
          .bulkDelete(stale.map((row) => row.seq ?? 0))
          .then(() => stale),
      ),
  );
};

/**
 * Turns failed rows and rows left `sending` by a closed tab back into waiting ones.
 *
 * @param states - Which states go back to waiting.
 * @param database - Database override (tests).
 */
export const rewindRows = async (
  states: readonly OutboxRow["state"][],
  database?: WorkspaceDatabase,
): Promise<void> => {
  await (
    await open(database)
  ).outbox
    .filter((row) => states.includes(row.state))
    .modify({ state: "waiting" });
};

/**
 * Removes the waiting or failed rows that match.
 *
 * @param match - Which rows (a row being sent never matches).
 * @param database - Database override (tests).
 * @returns The removed rows.
 */
export const discardRows = async (
  match: (row: OutboxRow) => boolean,
  database?: WorkspaceDatabase,
): Promise<OutboxRow[]> => {
  const target = await open(database);
  return target.transaction("rw", target.outbox, () =>
    target.outbox
      .filter((row) => row.state !== "sending" && match(row))
      .toArray()
      .then((rows) =>
        target.outbox
          .bulkDelete(rows.map((row) => row.seq ?? 0))
          .then(() => rows),
      ),
  );
};
