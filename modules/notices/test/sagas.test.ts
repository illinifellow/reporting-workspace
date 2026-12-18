/**
 * @file The life of a notice.
 *
 * Fails when a plain notice never leaves or leaves before its time, when a keyed notice leaves
 * before its key settles, when a sticky one leaves without being hidden, or when the stack keeps
 * more than its limit.
 */
import { runSaga, stdChannel } from "redux-saga";
import type { UnknownAction } from "@reduxjs/toolkit";
import { NOTICES_CONFIG } from "@/modules/notices/config";
import {
  NOTICES_INITIAL_STATE,
  noticesActions,
  noticesSlice,
} from "@/modules/notices/reducer";
import { runNotice } from "@/modules/notices/sagas";

/**
 * Starts a notice's saga against the real reducer, on fake timers.
 *
 * @param post - What is posted.
 * @returns The state reader and a way to send actions the saga waits for.
 */
const startNotice = (post: Parameters<typeof noticesActions.SHOW>[0]) => {
  const channel = stdChannel<UnknownAction>();
  let state = NOTICES_INITIAL_STATE;
  const dispatch = (action: UnknownAction) => {
    state = noticesSlice.reducer(state, action);
    channel.put(action);
  };
  runSaga(
    { channel, dispatch, getState: () => state },
    runNotice,
    noticesActions.SHOW(post),
  );
  return { notices: () => state.data.notices, send: dispatch };
};

describe("runNotice", () => {
  beforeEach(() => jest.useFakeTimers());
  afterEach(() => jest.useRealTimers());

  /** A plain notice shows, fades after its time and leaves; fails when it lingers or leaves early. */
  it("shows a plain notice for its time, then fades and removes it", async () => {
    const { notices } = startNotice({ kind: "info", message: "Saved" });
    expect(notices()).toMatchObject([{ message: "Saved", shown: true }]);
    await jest.advanceTimersByTimeAsync(NOTICES_CONFIG.shownMs - 1);
    expect(notices()[0].shown).toBe(true);
    await jest.advanceTimersByTimeAsync(1);
    expect(notices()[0].shown).toBe(false);
    await jest.advanceTimersByTimeAsync(NOTICES_CONFIG.fadeMs);
    expect(notices()).toEqual([]);
  });

  /** A keyed notice outlives its time until the key settles; fails when it leaves on time. */
  it("keeps a keyed notice until its key settles", async () => {
    const { notices, send } = startNotice({
      kind: "warning",
      message: "Kept locally",
      key: "save",
    });
    await jest.advanceTimersByTimeAsync(NOTICES_CONFIG.shownMs * 2);
    expect(notices()[0].shown).toBe(true);
    send(noticesActions.SETTLE({ key: "save" }));
    expect(notices()[0].shown).toBe(false);
    await jest.advanceTimersByTimeAsync(NOTICES_CONFIG.fadeMs);
    expect(notices()).toEqual([]);
  });

  /** No notice stays forever: a sticky one leaves after `longestMs`; fails when it hangs on. */
  it("closes a sticky notice after the longest time", async () => {
    const { notices } = startNotice({
      kind: "error",
      message: "Voice stopped",
      sticky: true,
    });
    await jest.advanceTimersByTimeAsync(
      NOTICES_CONFIG.longestMs + NOTICES_CONFIG.fadeMs,
    );
    expect(notices()).toEqual([]);
  });

  /** A sticky notice stays until hidden; fails when time alone removes it. */
  it("keeps a sticky notice until it is hidden", async () => {
    const { notices, send } = startNotice({
      kind: "error",
      message: "Offline",
      sticky: true,
    });
    await jest.advanceTimersByTimeAsync(NOTICES_CONFIG.shownMs * 2);
    expect(notices()).toHaveLength(1);
    send(noticesActions.HIDE({ id: notices()[0].id }));
    await jest.advanceTimersByTimeAsync(NOTICES_CONFIG.fadeMs);
    expect(notices()).toEqual([]);
  });

  /** The countdown stands still under the pointer; fails when a hovered notice leaves while read. */
  it("pauses the countdown while the notice is hovered", async () => {
    const { notices, send } = startNotice({ kind: "info", message: "Saved" });
    const id = notices()[0].id;
    await jest.advanceTimersByTimeAsync(NOTICES_CONFIG.shownMs - 100);
    send(noticesActions.PAUSE({ id }));
    await jest.advanceTimersByTimeAsync(NOTICES_CONFIG.longestMs);
    expect(notices()[0].shown).toBe(true);
    send(noticesActions.RESUME({ id }));
    await jest.advanceTimersByTimeAsync(99);
    expect(notices()[0].shown).toBe(true);
    await jest.advanceTimersByTimeAsync(1);
    expect(notices()[0].shown).toBe(false);
  });

  /** A notice with a button counts twice as long; fails when its button vanishes at the plain time. */
  it("shows a notice with a button twice as long", async () => {
    const { notices } = startNotice({
      kind: "info",
      message: "Removed",
      button: { label: "Undo", action: { type: "undo" } },
    });
    await jest.advanceTimersByTimeAsync(NOTICES_CONFIG.shownMs * 2 - 1);
    expect(notices()[0].shown).toBe(true);
    await jest.advanceTimersByTimeAsync(1);
    expect(notices()[0].shown).toBe(false);
  });

  /** Closing a plain notice ends it at once; fails when a closed notice stays in the store. */
  it("removes a closed plain notice after its fade", async () => {
    const { notices, send } = startNotice({ kind: "info", message: "Saved" });
    send(noticesActions.HIDE({ id: notices()[0].id }));
    await jest.advanceTimersByTimeAsync(NOTICES_CONFIG.fadeMs);
    expect(notices()).toEqual([]);
  });
});

describe("notices reducer", () => {
  /** The oldest plain notices go past the limit, sticky ones stay; fails when the stack overflows. */
  it("keeps at most the configured number, sparing sticky notices", () => {
    const add = (id: string, sticky = false) =>
      noticesActions.ADD({
        id,
        kind: "info",
        message: id,
        shown: true,
        sticky,
      });
    let state = noticesSlice.reducer(
      NOTICES_INITIAL_STATE,
      add("sticky", true),
    );
    for (let index = 0; index < NOTICES_CONFIG.maxShown + 2; index += 1)
      state = noticesSlice.reducer(state, add(`plain${index}`));
    const ids = state.data.notices.map(({ id }) => id);
    expect(ids).toHaveLength(NOTICES_CONFIG.maxShown);
    expect(ids[0]).toBe("sticky");
    expect(ids).not.toContain("plain0");
  });
});
