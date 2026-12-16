/**
 * The Web Speech API engine: the browser's own continuous recognition with partial results.
 *
 * Chrome sends the audio to its speech service, so it needs a connection. Each result the browser
 * marks final becomes one phrase; the not-yet-final results of the event make the partial text.
 */
import type {
  RecognitionEngine,
  RecognitionErrorCode,
  RecognitionEvents,
} from "@/modules/voice/recognition";

/** The part of a recognition result this engine reads. */
interface SpeechAlternative {
  transcript: string;
  confidence: number;
}

/** One result of a recognition event. */
interface SpeechResult {
  isFinal: boolean;
  length: number;
  [index: number]: SpeechAlternative;
}

/** A recognition event. */
interface SpeechResultEvent {
  resultIndex: number;
  results: { length: number; [index: number]: SpeechResult };
}

/** The browser recogniser, as far as this engine uses it. */
interface BrowserRecognition {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  maxAlternatives: number;
  onresult: ((event: SpeechResultEvent) => void) | null;
  onerror: ((event: { error: string }) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
  abort: () => void;
}

/** The recogniser's constructor in this browser. */
type RecognitionConstructor = new () => BrowserRecognition;

/**
 * @returns The browser's recogniser constructor, prefixed or not; `undefined` when absent.
 */
const recognitionConstructor = (): RecognitionConstructor | undefined => {
  if (typeof window === "undefined") return undefined;
  const scope = window as unknown as Record<string, unknown>;
  return (scope.SpeechRecognition ?? scope.webkitSpeechRecognition) as
    RecognitionConstructor | undefined;
};

/** Browser errors that end nothing: silence and our own abort. */
const IGNORED_ERRORS = new Set(["no-speech", "aborted"]);

/**
 * Maps a browser error to the adapter's code.
 *
 * @param error - `SpeechRecognitionErrorEvent.error`.
 * @returns The code.
 */
const errorCodeOf = (error: string): RecognitionErrorCode =>
  error === "not-allowed" || error === "service-not-allowed"
    ? "notAllowed"
    : error === "network"
      ? "network"
      : error === "audio-capture"
        ? "noMicrophone"
        : "failed";

/**
 * Hands one recognition event to the adapter's callbacks.
 *
 * @param event - The browser event.
 * @param events - The adapter's callbacks.
 */
export const deliverResults = (
  event: SpeechResultEvent,
  events: Pick<RecognitionEvents, "onPartial" | "onFinal">,
): void => {
  let partial = "";
  for (
    let index = event.resultIndex;
    index < event.results.length;
    index += 1
  ) {
    const result = event.results[index];
    const best = result[0];
    if (!best) continue;
    if (result.isFinal) {
      const text = best.transcript.trim();
      if (text)
        events.onFinal(
          text,
          Number.isFinite(best.confidence) && best.confidence > 0
            ? best.confidence
            : null,
        );
    } else partial += best.transcript;
  }
  events.onPartial(partial.trim());
};

/** The engine. */
export const webSpeechEngine: RecognitionEngine = {
  id: "webSpeech",
  isAvailable: () => Boolean(recognitionConstructor()),
  create: ({ language }, events) => {
    const Recognition = recognitionConstructor();
    if (!Recognition) {
      return {
        start: () => events.onError("unsupported"),
        stop: () => undefined,
        abort: () => undefined,
      };
    }
    const recognition = new Recognition();
    recognition.lang = language;
    recognition.continuous = true;
    recognition.interimResults = true;
    recognition.maxAlternatives = 1;
    recognition.onresult = (event) => deliverResults(event, events);
    recognition.onerror = ({ error }) => {
      if (!IGNORED_ERRORS.has(error)) events.onError(errorCodeOf(error));
    };
    recognition.onend = () => events.onEnd();
    return {
      start: () => recognition.start(),
      stop: () => recognition.stop(),
      abort: () => recognition.abort(),
    };
  },
};
