/**
 * Listening: the microphone and the recogniser, from `voice.listen { on: true }` to `{ on: false }`.
 *
 * One listening session at a time. It opens the chosen microphone for the loudness meter, starts
 * the recogniser, and turns its events into the store: the live phrase (`voice/PARTIAL`) and each
 * finished phrase (`voice/HEARD`). A phrase ends when the recogniser marks it final, or when the
 * microphone stays quiet for the configured pause while a phrase is pending (the recogniser is
 * then stopped, which delivers the phrase, and started again). A recogniser that ends by itself is
 * restarted while listening is on. Stopping delivers the phrase still being said, so a held Space
 * runs what was said when it is let go. Every teardown (stop, error, cancellation) lives in
 * `finally`: the microphone's tracks stop, which clears the browser's recording mark.
 */
import type { Action } from "@reduxjs/toolkit";
import type { PaneId } from "@/modules/workstation/panes";
import type { SagaIterator, Task } from "redux-saga";
import { buffers, channel, type Channel } from "redux-saga";
import { call, delay, fork, put, race, select, take } from "redux-saga/effects";
import { logger } from "@/modules/logger";
import { DEFAULT_LOCALE } from "@/modules/i18n";
import { noticesActions } from "@/modules/notices/reducer";
import { selectPreferences } from "@/modules/settings/selectors";
import { workstationActions } from "@/modules/workstation/reducer";
import { selectListening } from "@/modules/workstation/selectors";
import {
  createMicrophoneGraph,
  stepBallistics,
  teardownMicrophoneGraph,
  type MicrophoneGraph,
} from "@/modules/voice/audio/analyser";
import { audioContextProvider } from "@/modules/voice/audio/context";
import { meter, meterBands } from "@/modules/voice/audio/meter";
import { VOICE_CONFIG } from "@/modules/voice/config";
import {
  recognitionEngine,
  type RecognitionErrorCode,
  type Recognizer,
} from "@/modules/voice/recognition";
import { voiceActions } from "@/modules/voice/reducer";
import { resolveVoiceStrings } from "@/modules/voice/strings";

/** What the recogniser reported, as a channel message. */
type RecognitionMessage =
  | { kind: "partial"; text: string }
  | { kind: "final"; text: string; confidence: number | null }
  | { kind: "error"; code: RecognitionErrorCode }
  | { kind: "end" };

/** How long a stop waits for the recogniser's last phrase, ms. */
const STOP_GRACE_MS = 2000;

/**
 * Whether an action stops listening.
 *
 * @param action - Any action.
 * @returns True for `workstation/SET_LISTENING false`.
 */
const isStopListening = (action: Action): boolean =>
  workstationActions.SET_LISTENING.match(action) && !action.payload;

/**
 * Maps a `getUserMedia` failure to the adapter's error code.
 *
 * @param error - The rejection.
 * @returns `notAllowed` for a refused permission, `noMicrophone` for a missing or unusable device,
 *   else `failed`.
 */
export const microphoneErrorOf = (error: unknown): RecognitionErrorCode => {
  const name = (error as { name?: string } | null)?.name;
  if (name === "NotAllowedError" || name === "SecurityError")
    return "notAllowed";
  if (
    name === "NotFoundError" ||
    name === "OverconstrainedError" ||
    name === "NotReadableError"
  )
    return "noMicrophone";
  return "failed";
};

/** Whether a `getUserMedia` failure means the asked device is not there (as opposed to refused). */
const isMissingDevice = (error: unknown): boolean => {
  const name = (error as { name?: string } | null)?.name;
  return name === "NotFoundError" || name === "OverconstrainedError";
};

/**
 * Opens a microphone stream: the chosen device, or the system's default one when the chosen device
 * is not connected (its id is gone, as a phone microphone's is after it reconnects). The stored
 * choice is left as it is, so it applies again once that device is back.
 *
 * @param deviceId - The chosen device, `default` for the system's.
 * @returns The stream, and whether the default device stands in for a missing chosen one.
 * @throws The `getUserMedia` rejection (no permission, no device at all).
 */
export const requestMicrophoneStream = async (
  deviceId: string,
): Promise<{ stream: MediaStream; fallback: boolean }> => {
  if (typeof navigator === "undefined" || !navigator.mediaDevices?.getUserMedia)
    throw Object.assign(new Error("No microphone access in this browser"), {
      name: "NotFoundError",
    });
  if (deviceId === "default")
    return {
      stream: await navigator.mediaDevices.getUserMedia({ audio: true }),
      fallback: false,
    };
  try {
    return {
      stream: await navigator.mediaDevices.getUserMedia({
        audio: { deviceId: { exact: deviceId } },
      }),
      fallback: false,
    };
  } catch (error) {
    if (!isMissingDevice(error)) throw error;
    logger.warn("voice: the chosen microphone is missing, using the default", {
      deviceId,
      reason: (error as { name?: string }).name,
    });
    return {
      stream: await navigator.mediaDevices.getUserMedia({ audio: true }),
      fallback: true,
    };
  }
};

/**
 * Opens the microphone for the meter.
 *
 * @param deviceId - The chosen device, `default` for the system's; a missing one gives way to the
 *   default ({@link requestMicrophoneStream}).
 * @returns The analyser graph (`null` when Web Audio cannot run: the stream is then stopped and
 *   recognition works without a meter), and whether the default device stands in for the chosen.
 * @throws The `getUserMedia` rejection (no permission, no device).
 */
export const openMicrophone = async (
  deviceId: string,
): Promise<{ graph: MicrophoneGraph | null; fallback: boolean }> => {
  const { stream, fallback } = await requestMicrophoneStream(deviceId);
  const context = audioContextProvider.primeOnGesture();
  if (context) await context.resume();
  if (!context || context.state !== "running") {
    for (const track of stream.getTracks()) track.stop();
    logger.warn("voice meter unavailable: audio context not running", {
      state: context?.state ?? "none",
    });
    return { graph: null, fallback };
  }
  return { graph: createMicrophoneGraph(stream, context), fallback };
};

/**
 * Reports a failed or broken session: the store, the microphone state and a notice.
 *
 * @param code - Why.
 */
function* failListeningSaga(code: RecognitionErrorCode) {
  logger.warn("voice listening failed", { code });
  yield put(voiceActions.LISTEN_FAILED(code));
  yield put(workstationActions.SET_LISTENING(false));
  yield put(
    noticesActions.SHOW({
      kind: "error",
      message: resolveVoiceStrings(DEFAULT_LOCALE).notices[code],
      key: "voice.listen",
    }),
  );
}

/**
 * One listening session, until `voice.listen { on: false }`, an error or cancellation.
 *
 * @returns Saga iterator.
 */
export function* listenSessionSaga(): SagaIterator {
  yield put(voiceActions.LISTEN_STARTING());
  const preferences: ReturnType<typeof selectPreferences> =
    yield select(selectPreferences);
  yield put(voiceActions.SET_MODE(preferences.voice.mode));
  const engine = recognitionEngine();
  if (!engine.isAvailable()) {
    yield call(failListeningSaga, "unsupported");
    return;
  }
  if (typeof navigator !== "undefined" && !navigator.onLine) {
    yield call(failListeningSaga, "network");
    return;
  }
  const messages: Channel<RecognitionMessage> = channel(buffers.expanding(16));
  const recognizer: Recognizer = engine.create(
    { language: preferences.voice.language },
    {
      onPartial: (text) => messages.put({ kind: "partial", text }),
      onFinal: (text, confidence) =>
        messages.put({ kind: "final", text, confidence }),
      onError: (code) => messages.put({ kind: "error", code }),
      onEnd: () => messages.put({ kind: "end" }),
    },
  );
  // Shared with the frame loop: whether a phrase is pending, and whether it is being delivered.
  const phrase = { pending: false, flushing: false, startedAt: 0 };
  let graph: MicrophoneGraph | null = null;
  let frame = 0;
  let looping = true;
  let failed: RecognitionErrorCode | null = null;
  try {
    try {
      const opened: { graph: MicrophoneGraph | null; fallback: boolean } =
        yield call(openMicrophone, preferences.voice.microphone);
      graph = opened.graph;
      if (opened.fallback)
        yield put(
          noticesActions.SHOW({
            kind: "warning",
            message: resolveVoiceStrings(DEFAULT_LOCALE).microphoneFallback,
          }),
        );
    } catch (error) {
      failed = microphoneErrorOf(error);
      return;
    }
    // Let go while the microphone was opening (a short hold): nothing to listen to.
    if (!(yield select(selectListening))) return;
    recognizer.start();
    yield put(voiceActions.LISTEN_STARTED(Date.now()));
    const meterGraph = graph;
    let quietSince = Date.now();
    const renderFrame = () => {
      if (!looping || !meterGraph) return;
      meterGraph.analyser.getByteFrequencyData(meterGraph.bytes);
      stepBallistics(
        meterGraph.levels,
        meterGraph.bytes,
        VOICE_CONFIG.meter.release,
      );
      meter.push(meterGraph.levels);
      const now = Date.now();
      if (
        meterBands(meterGraph.levels).level >
        VOICE_CONFIG.endOfSpeech.silenceLevel
      )
        quietSince = now;
      else if (
        phrase.pending &&
        !phrase.flushing &&
        now - quietSince >= preferences.voice.pauseMs
      ) {
        phrase.flushing = true;
        recognizer.stop();
      }
      frame = requestAnimationFrame(renderFrame);
    };
    if (meterGraph && typeof requestAnimationFrame === "function")
      frame = requestAnimationFrame(renderFrame);
    let restarts = 0;
    let stopping = false;
    while (true) {
      // Once stopping, the last phrase is waited for only so long.
      const { message, stop } = stopping
        ? yield race({ message: take(messages), grace: delay(STOP_GRACE_MS) })
        : yield race({ message: take(messages), stop: take(isStopListening) });
      if (stop) {
        stopping = true;
        recognizer.stop();
        continue;
      }
      if (!message) break;
      const event = message as RecognitionMessage;
      if (event.kind === "partial") {
        restarts = 0;
        if (event.text && !phrase.pending) phrase.startedAt = Date.now();
        phrase.pending = Boolean(event.text);
        yield put(voiceActions.PARTIAL(event.text));
      } else if (event.kind === "final") {
        restarts = 0;
        const now = new Date();
        const role: { kind: string; pane?: PaneId } | null = yield select(
          (state: {
            winsync: { data: { role: { kind: string; pane?: PaneId } | null } };
          }) => state.winsync.data.role,
        );
        yield put(
          voiceActions.HEARD({
            from: role?.kind === "pane" && role.pane ? role.pane : null,
            text: event.text,
            confidence: event.confidence,
            startedAt: new Date(
              phrase.pending ? phrase.startedAt : now.getTime(),
            ).toISOString(),
            endedAt: now.toISOString(),
          }),
        );
        phrase.pending = false;
      } else if (event.kind === "error") {
        failed = event.code;
        break;
      } else {
        if (stopping) break;
        phrase.flushing = false;
        phrase.pending = false;
        restarts += 1;
        if (restarts > VOICE_CONFIG.recognition.maxRestarts) {
          failed = "failed";
          break;
        }
        recognizer.start();
      }
    }
  } finally {
    looping = false;
    if (typeof cancelAnimationFrame === "function") cancelAnimationFrame(frame);
    teardownMicrophoneGraph(graph);
    recognizer.abort();
    messages.close();
    meter.silence();
    if (failed) yield call(failListeningSaga, failed);
    else yield put(voiceActions.LISTEN_STOPPED());
  }
}

/**
 * Starts a listening session on `voice.listen { on: true }`, one at a time; the session itself
 * answers `{ on: false }`.
 *
 * @returns Saga iterator; never ends.
 */
export function* listenWatcherSaga(): SagaIterator {
  let session: Task | null = null;
  while (true) {
    const action: ReturnType<typeof workstationActions.SET_LISTENING> =
      yield take(workstationActions.SET_LISTENING.type);
    if (action.payload && !session?.isRunning())
      session = yield fork(listenSessionSaga);
  }
}
