/**
 * The `outbox` slice: what the outbound journal holds (without bodies), whether the server answers,
 * and the events of each pass that other modules react to.
 *
 * Event actions carry what a module needs to settle its own state: `SENT` the answer and the body
 * that was sent, `REFUSED` and `RETRYING` the error with its body (a 409 carries the server's latest
 * version), `DEFERRED` every write left waiting when the network went, `DROPPED` the writes of a
 * dataset that was reset.
 */
import { createSlice, type PayloadAction } from "@reduxjs/toolkit";
import type { OutboxItem } from "@/modules/outbox/journal";
import type { RequestError, RequestState } from "@/store/types";

/** Whether the server answers. */
export type OutboxConnection = "online" | "offline";

/** A failed attempt as the event carries it. */
export interface OutboxFailure {
  status: number;
  code: string | null;
  requestId: string | null;
  /** The parsed error body (domain codes carry data). */
  body: unknown;
}

/** State of the `outbox` slice. */
export interface OutboxState {
  data: {
    /** The journal in sending order. */
    items: OutboxItem[];
    /** When the last write reached the server, ms since epoch. */
    lastSentAt: number | null;
  };
  ui: { connection: OutboxConnection };
  requests: { drain: RequestState };
  errors: { drain: RequestError };
}

/** Initial state: nothing known, assumed online until the browser says otherwise. */
export const OUTBOX_INITIAL_STATE: OutboxState = {
  data: { items: [], lastSentAt: null },
  ui: { connection: "online" },
  requests: { drain: "idle" },
  errors: { drain: null },
};

/** The `outbox` slice (see the file block for its events). */
export const outboxSlice = createSlice({
  name: "outbox",
  initialState: OUTBOX_INITIAL_STATE,
  reducers: {
    /** The journal as read from IndexedDB. */
    LOADED: (state, action: PayloadAction<OutboxItem[]>) => {
      state.data.items = action.payload;
    },
    /** Send now: a module appended a write, or the reader asked. */
    KICK: () => undefined,
    /** Every failed or waiting write goes again now (the sync centre's "Retry now"). */
    RETRY_ALL: () => undefined,
    /** One refused write goes again now (its row's "Retry"). */
    RETRY: (_state, _action: PayloadAction<{ seq: number }>) => undefined,
    /** The reader gave up on one write. */
    DISCARD: (_state, _action: PayloadAction<{ seq: number }>) => undefined,
    /** The reader gave up on every refused write ("Discard all refused"). */
    DISCARD_REFUSED: () => undefined,
    CONNECTION_CHANGED: (state, action: PayloadAction<OutboxConnection>) => {
      state.ui.connection = action.payload;
    },
    DRAIN: (state) => {
      state.requests.drain = "pending";
    },
    DRAINED: (state, action: PayloadAction<{ offline: boolean }>) => {
      state.requests.drain = action.payload.offline ? "failure" : "success";
      state.errors.drain = action.payload.offline ? "NETWORK" : null;
    },
    SENDING: (_state, _action: PayloadAction<{ item: OutboxItem }>) =>
      undefined,
    SENT: (
      state,
      action: PayloadAction<{
        item: OutboxItem;
        body: unknown;
        result: unknown;
      }>,
    ) => {
      state.data.lastSentAt = action.payload.item.lastAttemptAt;
      state.ui.connection = "online";
    },
    REFUSED: (
      state,
      _action: PayloadAction<{ item: OutboxItem; error: OutboxFailure }>,
    ) => {
      state.ui.connection = "online";
    },
    RETRYING: (
      _state,
      _action: PayloadAction<{ item: OutboxItem; error: OutboxFailure }>,
    ) => undefined,
    DEFERRED: (state, _action: PayloadAction<{ items: OutboxItem[] }>) => {
      state.ui.connection = "offline";
    },
    DROPPED: (_state, _action: PayloadAction<{ items: OutboxItem[] }>) =>
      undefined,
    /** A background write the server refused as invalid left the journal without a notice. */
    ABANDONED: (
      _state,
      _action: PayloadAction<{ item: OutboxItem; error: OutboxFailure }>,
    ) => undefined,
  },
});

/** Actions of the slice. */
export const outboxActions = outboxSlice.actions;
