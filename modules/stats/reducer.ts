/**
 * The `stats` slice: the answers of the Stats screen by kind (each with the period or date it was
 * read for), the open sub-screen and the period.
 */
import { createSlice, type PayloadAction } from "@reduxjs/toolkit";
import {
  STATS_CONFIG,
  type StatsRange,
  type StatsSection,
} from "@/modules/stats/config";
import {
  STATS_KINDS,
  type StatsData,
  type StatsKind,
} from "@/modules/stats/services";
import type { RequestError, RequestState } from "@/store/types";

/** An answer with the key it was read for (a period, or a date for `bouts`). */
export interface StatsSlot<TValue> {
  key: string;
  value: TValue;
}

/** A loaded answer of any kind. */
export type StatsLoaded = {
  [TKind in StatsKind]: { kind: TKind; key: string; value: StatsData[TKind] };
}[StatsKind];

/** State of the `stats` slice. */
export interface StatsState {
  data: { [TKind in StatsKind]: StatsSlot<StatsData[TKind]> | null };
  ui: {
    section: StatsSection;
    range: StatsRange;
    /** When the last full load finished, ms since epoch. */
    updatedAt: number | null;
  };
  requests: Record<StatsKind, RequestState>;
  errors: Record<StatsKind, RequestError>;
}

/**
 * Builds a record with one value per kind.
 *
 * @param value - The value of every kind.
 * @returns The record.
 */
const perKind = <TValue>(value: TValue) =>
  Object.fromEntries(STATS_KINDS.map((kind) => [kind, value])) as Record<
    StatsKind,
    TValue
  >;

/** Initial state. */
export const STATS_INITIAL_STATE: StatsState = {
  data: perKind(null) as StatsState["data"],
  ui: {
    section: STATS_CONFIG.sections[0],
    range: STATS_CONFIG.defaultRange,
    updatedAt: null,
  },
  requests: perKind<RequestState>("idle"),
  errors: perKind<RequestError>(null),
};

/** The slice. */
export const statsSlice = createSlice({
  name: "stats",
  initialState: STATS_INITIAL_STATE,
  reducers: {
    /** Loads what the open sub-screen shows (the saga reads every kind it needs). */
    LOAD: () => undefined,
    OPEN_SECTION: (state, action: PayloadAction<StatsSection>) => {
      state.ui.section = action.payload;
    },
    SET_RANGE: (state, action: PayloadAction<StatsRange>) => {
      state.ui.range = action.payload;
    },
    GET: (state, action: PayloadAction<{ kind: StatsKind; key: string }>) => {
      state.requests[action.payload.kind] = "pending";
      state.errors[action.payload.kind] = null;
    },
    GET_SUCCEEDED: (state, action: PayloadAction<StatsLoaded>) => {
      const { kind, key, value } = action.payload;
      (state.data as Record<StatsKind, StatsSlot<unknown> | null>)[kind] = {
        key,
        value,
      };
      state.requests[kind] = "success";
    },
    GET_FAILED: (
      state,
      action: PayloadAction<{ kind: StatsKind; error: RequestError }>,
    ) => {
      state.requests[action.payload.kind] = "failure";
      state.errors[action.payload.kind] = action.payload.error;
    },
    LOADED: (state, action: PayloadAction<number>) => {
      state.ui.updatedAt = action.payload;
    },
    CLEARED: () => STATS_INITIAL_STATE,
  },
});

/** Actions of the slice. */
export const statsActions = statsSlice.actions;
