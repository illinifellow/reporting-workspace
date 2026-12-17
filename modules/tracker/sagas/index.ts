/**
 * Sagas of the activity tracker: measure active reading per case and hand it to the outbound journal.
 *
 * Every `tickMs` the meter reads the open case, the tab's visibility and the window's focus; key,
 * pointer and wheel input keep the reader active. Closed intervals go to the journal at once, in
 * batches of `batchSize`, as `POST /api/reading-intervals` writes of their own lane (so a reload or
 * an outage loses none); the journal sends them, each batch under an Idempotency-Key derived from
 * its ids.
 */
import { eventChannel, type EventChannel } from "redux-saga";
import {
  call,
  fork,
  put,
  select,
  take,
  type ForkEffect,
} from "redux-saga/effects";
import { uuidv7 } from "@/modules/keyimage/uuid";
import { logger } from "@/modules/logger";
import { appendWrite, outboxActions } from "@/modules/outbox";
import {
  isIndexedDbAvailable,
  READING_INTERVALS_LANE,
  READING_INTERVALS_PATH,
} from "@/modules/storage";
import { TRACKER_CONFIG } from "@/modules/tracker/config";
import {
  ActivityMeter,
  batchesOf,
  type ReadingInterval,
} from "@/modules/tracker/meter";
import type { RootState } from "@/store/state";

/** What the page channel emits. */
type PageEvent = "input" | "tick" | "hidden";

/**
 * Listens to the page: input, visibility and a tick every `tickMs`.
 *
 * @returns The channel.
 */
const pageChannel = (): EventChannel<PageEvent> =>
  eventChannel((emit) => {
    const onInput = () => emit("input");
    const onVisibility = () => {
      if (document.visibilityState === "hidden") emit("hidden");
    };
    const timer = setInterval(() => emit("tick"), TRACKER_CONFIG.tickMs);
    const inputs = ["keydown", "pointerdown", "pointermove", "wheel"] as const;
    for (const type of inputs)
      window.addEventListener(type, onInput, { passive: true });
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      clearInterval(timer);
      for (const type of inputs) window.removeEventListener(type, onInput);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  });

/**
 * Builds a batch's Idempotency-Key from its ids, so a retried batch is one request to the server.
 *
 * @param batch - The batch.
 * @returns The key.
 */
export const batchKey = (batch: readonly { id: string }[]): string =>
  `reading-intervals-${batch[0].id}-${batch[batch.length - 1].id}-${batch.length}`;

/**
 * Hands closed intervals to the journal.
 *
 * @param intervals - Intervals.
 */
export const queueIntervals = async (
  intervals: ReadingInterval[],
): Promise<void> => {
  if (!intervals.length || !isIndexedDbAvailable()) return;
  for (const batch of batchesOf(intervals, TRACKER_CONFIG.batchSize))
    await appendWrite({
      lane: READING_INTERVALS_LANE,
      kind: READING_INTERVALS_LANE,
      caseId: batch[0].caseId,
      epoch: null,
      detail: {
        minutes: Math.max(
          1,
          Math.round(
            batch.reduce((total, interval) => total + interval.activeMs, 0) /
              60_000,
          ),
        ),
      },
      request: {
        path: READING_INTERVALS_PATH,
        method: "POST",
        body: { intervals: batch },
        idempotencyKey: batchKey(batch),
      },
    });
};

/** Measures and queues. */
export function* trackerSaga() {
  if (typeof window === "undefined") return;
  const meter = new ActivityMeter(TRACKER_CONFIG, uuidv7);
  const channel: EventChannel<PageEvent> = yield call(pageChannel);
  while (true) {
    const event: PageEvent = yield take(channel);
    const now = Date.now();
    if (event === "input") {
      meter.input(now);
      continue;
    }
    const caseId: string | null = yield select(
      (state: RootState) => state.case.data.openId,
    );
    const closed =
      event === "hidden"
        ? [meter.close()].filter((interval): interval is ReadingInterval =>
            Boolean(interval),
          )
        : meter.tick(now, {
            caseId,
            visible: document.visibilityState === "visible",
            focused: document.hasFocus(),
          });
    if (!closed.length) continue;
    try {
      yield call(queueIntervals, closed);
      yield put(outboxActions.KICK());
    } catch (error) {
      logger.error("tracker: interval queue failed", {}, error);
    }
  }
}

/** @returns The tracker watchers. */
export const trackerEffects = (): ForkEffect[] => [fork(trackerSaga)];
