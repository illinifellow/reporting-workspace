/**
 * Sagas of the activity tracker: measure active reading per case and send it in batches.
 *
 * Every `tickMs` the meter reads the open case, the tab's visibility and the window's focus; key,
 * pointer and wheel input keep the reader active. Closed intervals go to the IndexedDB queue at once
 * (so a reload or an outage loses none) and are sent every `flushMs`, when the network returns and
 * when the page hides, as `POST /api/reading-intervals` with an Idempotency-Key derived from the
 * batch's ids; a batch leaves the queue only on a 2xx answer (a missing route keeps it queued).
 */
import { eventChannel, type EventChannel } from "redux-saga";
import {
  call,
  delay,
  fork,
  select,
  take,
  type ForkEffect,
} from "redux-saga/effects";
import { apiRequest, ApiRequestError } from "@/modules/http";
import { uuidv7 } from "@/modules/keyimage/uuid";
import { logger } from "@/modules/logger";
import {
  getWorkspaceDatabase,
  isIndexedDbAvailable,
  type ReadingIntervalRow,
} from "@/modules/storage";
import { TRACKER_CONFIG } from "@/modules/tracker/config";
import {
  ActivityMeter,
  batchesOf,
  type ReadingInterval,
} from "@/modules/tracker/meter";
import type { RootState } from "@/store/state";

/** What the page channel emits. */
type PageEvent = "input" | "tick" | "hidden" | "online";

/**
 * Listens to the page: input, visibility, the network, and a tick every `tickMs`.
 *
 * @returns The channel.
 */
const pageChannel = (): EventChannel<PageEvent> =>
  eventChannel((emit) => {
    const onInput = () => emit("input");
    const onVisibility = () => {
      if (document.visibilityState === "hidden") emit("hidden");
    };
    const onOnline = () => emit("online");
    const timer = setInterval(() => emit("tick"), TRACKER_CONFIG.tickMs);
    const inputs = ["keydown", "pointerdown", "pointermove", "wheel"] as const;
    for (const type of inputs)
      window.addEventListener(type, onInput, { passive: true });
    document.addEventListener("visibilitychange", onVisibility);
    window.addEventListener("online", onOnline);
    return () => {
      clearInterval(timer);
      for (const type of inputs) window.removeEventListener(type, onInput);
      document.removeEventListener("visibilitychange", onVisibility);
      window.removeEventListener("online", onOnline);
    };
  });

/**
 * Queues closed intervals.
 *
 * @param intervals - Intervals.
 */
export const queueIntervals = async (
  intervals: ReadingInterval[],
): Promise<void> => {
  if (!intervals.length || !isIndexedDbAvailable()) return;
  await (await getWorkspaceDatabase()).readingIntervals.bulkPut(intervals);
};

/**
 * Builds a batch's Idempotency-Key from its ids, so a retried batch is one request to the server.
 *
 * @param batch - The batch.
 * @returns The key.
 */
export const batchKey = (batch: readonly { id: string }[]): string =>
  `reading-intervals-${batch[0].id}-${batch[batch.length - 1].id}-${batch.length}`;

let flushing: Promise<void> | null = null;

/**
 * Sends the queue in batches; stops at the first failure (the rest waits for the next flush).
 *
 * @returns Resolves when done (one flush at a time).
 */
export const flushIntervals = (): Promise<void> => {
  if (flushing) return flushing;
  flushing = (async () => {
    if (!isIndexedDbAvailable()) return;
    const database = await getWorkspaceDatabase();
    const queued: ReadingIntervalRow[] = await database.readingIntervals
      .orderBy("id")
      .toArray();
    for (const batch of batchesOf(queued, TRACKER_CONFIG.batchSize)) {
      await apiRequest("/api/reading-intervals", {
        method: "POST",
        body: { intervals: batch },
        idempotencyKey: batchKey(batch),
      });
      await database.readingIntervals.bulkDelete(batch.map((row) => row.id));
    }
  })().finally(() => {
    flushing = null;
  });
  return flushing;
};

/** Sends the queue, logging real failures (an outage or a missing route just waits). */
function* flushSaga() {
  try {
    yield call(flushIntervals);
  } catch (error) {
    if (!(
      error instanceof ApiRequestError && [0, 404, 501].includes(error.status)
    ))
      logger.error("tracker: reading intervals were not stored", {}, error);
  }
}

/** Flushes the queue every `flushMs`. */
function* flushLoopSaga() {
  while (true) {
    yield call(flushSaga);
    yield delay(TRACKER_CONFIG.flushMs);
  }
}

/** Measures and queues. */
export function* trackerSaga() {
  if (typeof window === "undefined") return;
  yield fork(flushLoopSaga);
  const meter = new ActivityMeter(TRACKER_CONFIG, uuidv7);
  const channel: EventChannel<PageEvent> = yield call(pageChannel);
  while (true) {
    const event: PageEvent = yield take(channel);
    const now = Date.now();
    if (event === "input") {
      meter.input(now);
      continue;
    }
    if (event === "online") {
      yield fork(flushSaga);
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
    } catch (error) {
      logger.error("tracker: interval queue failed", {}, error);
    }
    if (event === "hidden") yield fork(flushSaga);
  }
}

/** @returns The tracker watchers. */
export const trackerEffects = (): ForkEffect[] => [fork(trackerSaga)];
