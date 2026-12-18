/**
 * @file The notices slice: the toasts standing in the corner of the workstation.
 *
 * A notice is posted with `notices/SHOW` (the saga gives it an id and its lifetime), added with
 * `ADD`, faded with `HIDE` and dropped with `REMOVE` once its fade is over. `SETTLE` ends a notice
 * posted under a key (a save that waited for the server, now through). At most `maxShown` stand at
 * once: when more arrive the oldest non-sticky ones go. Every field is plain data, so a notice's
 * action button carries a store action rather than a callback.
 */
import { createSlice, type PayloadAction } from "@reduxjs/toolkit";
import type { UnknownAction } from "@reduxjs/toolkit";
import { NOTICES_CONFIG } from "@/modules/notices/config";
import type { RequestError, RequestState } from "@/store/types";

/** What a notice reports; it picks the plate's colour. */
export type NoticeKind = "neutral" | "info" | "success" | "warning" | "error";

/** A link the notice carries. */
export interface NoticeLink {
  href: string;
  label: string;
}

/** A button the notice carries: its label and the action it dispatches. */
export interface NoticeAction {
  label: string;
  action: UnknownAction;
}

/** Text behind a "details" fold (an error's technical message) with its copy button. */
export interface NoticeDetail {
  text: string;
  label: string;
  copyLabel: string;
}

/** What a caller posts. */
export interface NoticePost {
  kind: NoticeKind;
  message: string;
  link?: NoticeLink;
  button?: NoticeAction;
  detail?: NoticeDetail;
  /** Keeps the notice until this key is settled (`SETTLE`) instead of the usual time; it still closes by itself after `longestMs`. */
  key?: string;
  /** Stays until hidden explicitly (it still closes by itself after `longestMs`) and is never pushed out by newer notices. */
  sticky?: boolean;
}

/** A notice on the stack. */
export interface Notice extends Omit<NoticePost, "key"> {
  id: string;
  /** `false` while it fades out. */
  shown: boolean;
}

/** The slice. */
export interface NoticesState {
  data: { notices: Notice[] };
  ui: Record<string, never>;
  requests: Record<string, RequestState>;
  errors: Record<string, RequestError>;
}

/** The slice before any notice is shown. */
export const NOTICES_INITIAL_STATE: NoticesState = {
  data: { notices: [] },
  ui: {},
  requests: {},
  errors: {},
};

/** The `notices` slice: the notices on screen. */
export const noticesSlice = createSlice({
  name: "notices",
  initialState: NOTICES_INITIAL_STATE,
  reducers: {
    /** Posts a notice; the saga adds it and runs its lifetime. */
    SHOW: (_state, _action: PayloadAction<NoticePost>) => undefined,
    /** Puts a notice on the stack, pushing out the oldest non-sticky ones beyond `maxShown`. */
    ADD: (state, { payload }: PayloadAction<Notice>) => {
      state.data.notices.push(payload);
      let extra = state.data.notices.length - NOTICES_CONFIG.maxShown;
      if (extra > 0)
        state.data.notices = state.data.notices.filter(
          (notice) => notice.sticky || extra-- <= 0,
        );
    },
    /** Starts the fade of one notice, or of all when no id is given. */
    HIDE: (state, { payload }: PayloadAction<{ id?: string } | undefined>) =>
      state.data.notices
        .filter((notice) => !payload?.id || notice.id === payload.id)
        .forEach((notice) => void (notice.shown = false)),
    /** Drops one notice, or all when no id is given. */
    REMOVE: (
      state,
      { payload }: PayloadAction<{ id?: string } | undefined>,
    ) => {
      state.data.notices = payload?.id
        ? state.data.notices.filter((notice) => notice.id !== payload.id)
        : [];
    },
    /** Ends the notice posted under `key`; handled by the saga. */
    SETTLE: (_state, _action: PayloadAction<{ key: string }>) => undefined,
    /** Stops the countdown of one notice while the pointer is over it; handled by the saga. */
    PAUSE: (_state, _action: PayloadAction<{ id: string }>) => undefined,
    /** Lets the countdown of a paused notice run on; handled by the saga. */
    RESUME: (_state, _action: PayloadAction<{ id: string }>) => undefined,
  },
});

/** Actions of the slice. */
export const noticesActions = noticesSlice.actions;
