/**
 * @file poll — the periodic refresh every window uses, run only while the window is looked at.
 *
 * A refresh behind a hidden tab or a pane window in the background is work for nobody: every round
 * trip settles its slice twice and re-renders the page. {@link pollSaga} ticks every `intervalMs`
 * while the document is visible, stops while it is hidden, and ticks at once when it is shown
 * again, so a window coming back never shows data up to one interval old.
 */
import type { UnknownAction } from "@reduxjs/toolkit";
import { eventChannel, type EventChannel } from "redux-saga";
import { call, delay, put, race, take } from "redux-saga/effects";

/** @returns Whether the document is shown (always outside a browser). */
const isVisible = () =>
  typeof document === "undefined" || document.visibilityState !== "hidden";

/** @returns A channel of the document's visibility changes: `true` shown, `false` hidden. */
const visibilityChannel = (): EventChannel<{ visible: boolean }> =>
  eventChannel((emit) => {
    const onChange = () => emit({ visible: isVisible() });
    document.addEventListener("visibilitychange", onChange);
    return () => document.removeEventListener("visibilitychange", onChange);
  });

/**
 * Dispatches `tick()` every `intervalMs` while the document is visible; hidden, it waits, and on
 * being shown again ticks at once. Runs until cancelled.
 *
 * @param tick - Builds the action one tick dispatches.
 * @param intervalMs - Pause between ticks while visible.
 */
export function* pollSaga(tick: () => UnknownAction, intervalMs: number) {
  if (typeof document === "undefined") return;
  const channel: EventChannel<{ visible: boolean }> =
    yield call(visibilityChannel);
  try {
    while (true) {
      if (!isVisible()) {
        let shown = false;
        while (!shown) {
          const change: { visible: boolean } = yield take(channel);
          shown = change.visible;
        }
        yield put(tick());
        continue;
      }
      const { elapsed } = yield race({
        elapsed: delay(intervalMs),
        changed: take(channel),
      });
      if (elapsed) yield put(tick());
    }
  } finally {
    channel.close();
  }
}
