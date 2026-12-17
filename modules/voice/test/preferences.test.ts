/**
 * Settings → Voice to listening: the recognition language the reader picked is the one the
 * recogniser is created with, and the defaults of the pause and the language are among the choices
 * the voice config offers. Breaks if listening goes back to a fixed language, or a default names a
 * pause or a language the settings screen cannot show.
 */
import { SETTINGS_CONFIG } from "@/modules/settings/config";
import { VOICE_CONFIG } from "@/modules/voice/config";
import { listenSessionSaga } from "@/modules/voice/sagas/listen";

const create = jest.fn();

jest.mock("@/modules/voice/recognition", () => ({
  ...jest.requireActual("@/modules/voice/recognition"),
  recognitionEngine: () => ({
    isAvailable: () => true,
    create: (...args: unknown[]) => {
      create(...args);
      return { start: jest.fn(), stop: jest.fn(), abort: jest.fn() };
    },
  }),
}));

describe("voice preferences", () => {
  beforeAll(() => {
    if (typeof navigator !== "undefined")
      Object.defineProperty(navigator, "onLine", {
        configurable: true,
        value: true,
      });
  });

  it("creates the recogniser in the language chosen in Settings → Voice", () => {
    const preferences = {
      ...SETTINGS_CONFIG.defaults,
      voice: { ...SETTINGS_CONFIG.defaults.voice, language: "en-GB" },
    };
    const saga = listenSessionSaga();
    saga.next(); // LISTEN_STARTING
    saga.next(); // select preferences
    saga.next(preferences); // SET_MODE
    saga.next(); // the recogniser is created, then the microphone opens
    expect(create).toHaveBeenCalledWith(
      { language: "en-GB" },
      expect.any(Object),
    );
  });

  it("defaults to a pause and a language the voice config offers", () => {
    expect(VOICE_CONFIG.endOfSpeech.pausesMs).toContain(
      SETTINGS_CONFIG.defaults.voice.pauseMs,
    );
    expect(VOICE_CONFIG.recognition.languages).toContain(
      SETTINGS_CONFIG.defaults.voice.language,
    );
  });
});
