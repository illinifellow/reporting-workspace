/**
 * One pass over the outbound journal: sends what may go, in order, and says what happened to each
 * write.
 *
 * - A lane goes strictly in order: a write that is failed (refused) or still sending holds every
 *   later write of its lane back; other lanes go on.
 * - A 2xx answer removes the write (`sent`).
 * - No answer at all means the network is gone: the pass stops, every write stays (`offline`).
 * - 401 means no session (the sign-in page, an expired cookie): the pass stops, every write stays
 *   until a session exists (`unauthorized`).
 * - A transient failure (5xx, 429, 408, a code in `transientCodes`; see `failure.ts`) keeps the
 *   write waiting and holds its lane until the next pass (`retrying`).
 * - 409 DATASET_EPOCH_STALE means the dataset was reset: every write of that dataset and older
 *   leaves (`dropped`).
 * - Any other refusal of a background write (`backgroundKinds`: reading time) removes it
 *   (`abandoned`): the reader can neither fix nor redo it, and its lane moves on.
 * - Any other refusal is permanent: the write is marked failed with the reason (`refused`) and
 *   stays in the journal until its owner settles it or the reader discards it; it is never sent
 *   again as it is.
 */
import { ApiRequestError } from "@/modules/http";
import { isBackgroundKind } from "@/modules/outbox/config";
import { classifyFailure } from "@/modules/outbox/failure";
import type { OutboxRow } from "@/modules/storage";

/** What a pass reads and writes. */
export interface DrainStore {
  list: () => Promise<OutboxRow[]>;
  update: (seq: number, changes: Partial<OutboxRow>) => Promise<void>;
  remove: (seq: number) => Promise<void>;
  dropEpoch: (epoch: number) => Promise<OutboxRow[]>;
}

/** What happened to a write. */
export type DrainEvent =
  | { type: "sending"; row: OutboxRow }
  | { type: "sent"; row: OutboxRow; result: unknown }
  | { type: "refused"; row: OutboxRow; error: ApiRequestError }
  | { type: "retrying"; row: OutboxRow; error: ApiRequestError }
  | { type: "offline"; rows: OutboxRow[] }
  | { type: "dropped"; rows: OutboxRow[] }
  | { type: "abandoned"; row: OutboxRow; error: ApiRequestError };

/** How a pass ended. */
export interface DrainOutcome {
  /** The network was gone. */
  offline: boolean;
  /** The server answered 401: nothing is sent until the reader signs in. */
  unauthorized: boolean;
  /** Some write is waiting for a later pass (a transient failure). */
  retry: boolean;
  /** The longest `Retry-After` the server asked for, in ms, or `null`. */
  retryAfterMs: number | null;
}

/**
 * Picks the next write to send.
 *
 * @param rows - The journal in order.
 * @param held - Lanes this pass holds back already.
 * @returns The first waiting write whose lane is free, or `null`.
 */
export const nextWrite = (
  rows: readonly OutboxRow[],
  held: ReadonlySet<string>,
): OutboxRow | null => {
  const blocked = new Set(held);
  for (const row of rows) {
    if (blocked.has(row.lane)) continue;
    if (row.state === "waiting") return row;
    blocked.add(row.lane);
  }
  return null;
};

/**
 * Runs one pass.
 *
 * @param store - The journal.
 * @param send - Sends one write; resolves with the parsed answer, throws ApiRequestError.
 * @param onEvent - Told about every write as it goes.
 * @param now - Clock (tests).
 * @returns How the pass ended.
 * @throws Whatever `send` throws that is not an ApiRequestError (the write goes back to waiting).
 */
export const drainJournal = async (
  store: DrainStore,
  send: (row: OutboxRow) => Promise<unknown>,
  onEvent: (event: DrainEvent) => void,
  now: () => number = Date.now,
): Promise<DrainOutcome> => {
  const held = new Set<string>();
  const outcome: DrainOutcome = {
    offline: false,
    unauthorized: false,
    retry: false,
    retryAfterMs: null,
  };
  for (;;) {
    const row = nextWrite(await store.list(), held);
    if (!row?.seq) return outcome;
    const sending: OutboxRow = {
      ...row,
      state: "sending",
      attempts: row.attempts + 1,
      lastAttemptAt: now(),
    };
    await store.update(row.seq, sending);
    onEvent({ type: "sending", row: sending });
    try {
      const result = await send(sending);
      await store.remove(row.seq);
      onEvent({ type: "sent", row: sending, result });
    } catch (error) {
      if (!(error instanceof ApiRequestError)) {
        await store.update(row.seq, { state: "waiting" });
        throw error;
      }
      const reason = {
        status: error.status,
        code: error.code,
        requestId: error.requestId,
      };
      if (error.status === 0) {
        await store.update(row.seq, { state: "waiting", error: reason });
        onEvent({
          type: "offline",
          rows: (await store.list()).filter((item) => item.state === "waiting"),
        });
        return { ...outcome, offline: true };
      }
      if (error.status === 401) {
        await store.update(row.seq, { state: "waiting", error: reason });
        return { ...outcome, unauthorized: true };
      }
      if (error.code === "DATASET_EPOCH_STALE" && row.epoch !== null) {
        onEvent({ type: "dropped", rows: await store.dropEpoch(row.epoch) });
        continue;
      }
      const transient = classifyFailure(error) === "transient";
      if (isBackgroundKind(row.kind) && !transient) {
        await store.remove(row.seq);
        onEvent({ type: "abandoned", row: sending, error });
        continue;
      }
      held.add(row.lane);
      if (transient) {
        await store.update(row.seq, { state: "waiting", error: reason });
        outcome.retry = true;
        if (error.retryAfterSeconds)
          outcome.retryAfterMs = Math.max(
            outcome.retryAfterMs ?? 0,
            error.retryAfterSeconds * 1000,
          );
        onEvent({ type: "retrying", row: sending, error });
        continue;
      }
      await store.update(row.seq, { state: "failed", error: reason });
      onEvent({ type: "refused", row: { ...sending, state: "failed" }, error });
    }
  }
};
