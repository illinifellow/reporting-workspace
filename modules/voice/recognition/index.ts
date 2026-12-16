/**
 * Speech recognition behind one adapter interface.
 *
 * An engine turns microphone speech into text: live partial text while a phrase is being said, a
 * final text when the phrase ends. The voice saga talks only to this interface, so the browser's
 * Web Speech API (the default, named in `config.yaml`) can be replaced by a cloud engine without
 * touching anything else.
 */
import { VOICE_CONFIG } from "@/modules/voice/config";
import { webSpeechEngine } from "@/modules/voice/recognition/webSpeech";

/** Why recognition stopped working (the reason keys of `strings.yaml` → `errors`). */
export type RecognitionErrorCode =
  "unsupported" | "notAllowed" | "network" | "noMicrophone" | "failed";

/** What a recogniser reports. */
export interface RecognitionEvents {
  /** The phrase being said so far (replaces the previous partial text). */
  onPartial: (text: string) => void;
  /** A finished phrase with the engine's confidence (0..1), or `null` when it gives none. */
  onFinal: (text: string, confidence: number | null) => void;
  /** Recognition cannot go on. */
  onError: (code: RecognitionErrorCode) => void;
  /** The recogniser stopped (by itself or after `stop`). */
  onEnd: () => void;
}

/** A running recogniser. */
export interface Recognizer {
  /** Starts listening. */
  start: () => void;
  /** Stops listening and delivers the pending phrase as final. */
  stop: () => void;
  /** Stops at once, dropping the pending phrase. */
  abort: () => void;
}

/** An engine. */
export interface RecognitionEngine {
  /** The engine's id in `config.yaml`. */
  id: string;
  /** @returns Whether this browser can run the engine. */
  isAvailable: () => boolean;
  /**
   * Creates a recogniser.
   *
   * @param options - `language`: BCP 47 tag.
   * @param events - Where results go.
   * @returns The recogniser, not started.
   */
  create: (
    options: { language: string },
    events: RecognitionEvents,
  ) => Recognizer;
}

/** Engines by id. */
const ENGINES: Readonly<Record<string, RecognitionEngine>> = {
  [webSpeechEngine.id]: webSpeechEngine,
};

/**
 * The configured engine.
 *
 * @returns The engine `config.yaml` names.
 * @throws Error when the config names an engine that does not exist.
 */
export const recognitionEngine = (): RecognitionEngine => {
  const engine = ENGINES[VOICE_CONFIG.recognition.engine];
  if (!engine)
    throw new Error(
      `Unknown recognition engine "${VOICE_CONFIG.recognition.engine}", expected one of ${Object.keys(ENGINES).join(", ")}`,
    );
  return engine;
};
