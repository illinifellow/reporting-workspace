/**
 * The `command` slice: the one entry of every input, `command/INVOKE`, and what came of it.
 *
 * `data.last` records the last command carried out (with its source); `ui.paletteOpen` says
 * whether the palette shows. Refusals are recorded too, so the status bar can say why a command
 * did not run.
 */
import { createSlice, type PayloadAction } from "@reduxjs/toolkit";
import type { CommandSource } from "@/modules/command/types";
import type { RequestError, RequestState } from "@/store/types";

/** Payload of `command/INVOKE`. */
export interface InvokePayload {
  /** Command id. */
  id: string;
  /** Arguments, validated against the command's schema. */
  args?: unknown;
  /** Who invoked it. */
  source: CommandSource;
  /** Echoed in the outcome, so an invoker (a voice step) finds what came of its own invocation. */
  requestId?: string;
}

/** Payload of `command/FORWARDED`: an invocation sent to the window that shows the command's pane. */
export interface ForwardedPayload extends InvokePayload {
  /** The pane the command acts in. */
  pane: string;
  /** Pairs the forwarded invocation with its `FORWARD_SETTLED`. */
  forwardId: string;
}

/** Payload of `command/FORWARD_SETTLED`: what came of a forwarded invocation. */
export interface ForwardSettledPayload {
  forwardId: string;
  /** Reason key when refused, `null` when it ran. */
  reason: string | null;
}

/** A command that ran or was refused. */
export interface CommandOutcome {
  id: string;
  source: CommandSource;
  /** The invocation's `requestId`, when it had one. */
  requestId?: string;
  /** Reason key when refused, `null` when it ran. */
  reason: string | null;
  at: number;
}

/** State of the `command` slice. */
export interface CommandState {
  data: { last: CommandOutcome | null };
  ui: { paletteOpen: boolean };
  requests: Record<string, RequestState>;
  errors: Record<string, RequestError>;
}

/** Initial state. */
export const COMMAND_INITIAL_STATE: CommandState = {
  data: { last: null },
  ui: { paletteOpen: false },
  requests: {},
  errors: {},
};

/** The slice. */
export const commandSlice = createSlice({
  name: "command",
  initialState: COMMAND_INITIAL_STATE,
  reducers: {
    INVOKE: (_state, _action: PayloadAction<InvokePayload>) => undefined,
    /** Mirrored to the window family; the window showing `pane` carries the invocation out. */
    FORWARDED: (_state, _action: PayloadAction<ForwardedPayload>) => undefined,
    /** Mirrored back to the window that forwarded the invocation. */
    FORWARD_SETTLED: (_state, _action: PayloadAction<ForwardSettledPayload>) =>
      undefined,
    INVOKED: (state, action: PayloadAction<Omit<CommandOutcome, "reason">>) => {
      state.data.last = { ...action.payload, reason: null };
    },
    REFUSED: (state, action: PayloadAction<CommandOutcome>) => {
      state.data.last = action.payload;
    },
    SET_PALETTE_OPEN: (state, action: PayloadAction<boolean>) => {
      state.ui.paletteOpen = action.payload;
    },
  },
});

/** Actions of the slice. */
export const commandActions = commandSlice.actions;
