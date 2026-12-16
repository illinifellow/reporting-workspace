/**
 * @file A scripted speech recogniser for the voice tests: it stands in for the browser's
 * `SpeechRecognition`, and the test decides what it "hears".
 *
 * `installScriptedSpeech` adds an init script to a page that defines `SpeechRecognition` (and the
 * prefixed name) before the workspace loads. A recogniser started by the workspace becomes the
 * active one; `say` delivers a phrase to it as one final result with high confidence, the way
 * Chrome reports a finished phrase; `stop` and `abort` end it as Chrome does, with `onend`.
 */
import type { Page } from "@playwright/test";

/** The page-side hook the script exposes. */
const HOOK = "__scriptedSpeech";

/**
 * Defines the scripted recogniser in every document the page opens.
 *
 * @param page - The page.
 */
export const installScriptedSpeech = async (page: Page): Promise<void> => {
  await page.addInitScript((hook: string) => {
    type Result = {
      isFinal: boolean;
      length: number;
      0: { transcript: string; confidence: number };
    };
    interface Scripted {
      onresult: ((event: unknown) => void) | null;
      onerror: ((event: { error: string }) => void) | null;
      onend: (() => void) | null;
      results: Result[];
    }
    const state: { active: Scripted | null } = { active: null };
    const end = (recogniser: Scripted) => {
      if (state.active === recogniser) state.active = null;
      setTimeout(() => recogniser.onend?.(), 0);
    };
    class ScriptedRecognition implements Scripted {
      lang = "en-US";
      continuous = true;
      interimResults = true;
      maxAlternatives = 1;
      onresult: Scripted["onresult"] = null;
      onerror: Scripted["onerror"] = null;
      onend: Scripted["onend"] = null;
      results: Result[] = [];
      start() {
        this.results = [];
        state.active = this;
      }
      stop() {
        end(this);
      }
      abort() {
        end(this);
      }
    }
    const scope = window as unknown as Record<string, unknown>;
    scope.SpeechRecognition = ScriptedRecognition;
    scope.webkitSpeechRecognition = ScriptedRecognition;
    scope[hook] = {
      listening: () => state.active !== null,
      say: (text: string) => {
        const recogniser = state.active;
        if (!recogniser) return false;
        recogniser.results.push({
          isFinal: true,
          length: 1,
          0: { transcript: text, confidence: 0.96 },
        });
        const results: Record<number | "length", unknown> = {
          length: recogniser.results.length,
        };
        recogniser.results.forEach((result, index) => {
          results[index] = result;
        });
        recogniser.onresult?.({
          resultIndex: recogniser.results.length - 1,
          results,
        });
        return true;
      },
    };
  }, HOOK);
};

/**
 * @param page - The page.
 * @returns Whether the workspace is listening (a recogniser is started).
 */
export const isListening = (page: Page): Promise<boolean> =>
  page.evaluate(
    (hook) =>
      (window as unknown as Record<string, { listening: () => boolean }>)[
        hook
      ].listening(),
    HOOK,
  );

/**
 * Makes the active recogniser hear a phrase.
 *
 * @param page - The page.
 * @param text - What is "said".
 * @throws Error when nothing listens.
 */
export const say = async (page: Page, text: string): Promise<void> => {
  const heard = await page.evaluate(
    ({ hook, phrase }) =>
      (window as unknown as Record<string, { say: (text: string) => boolean }>)[
        hook
      ].say(phrase),
    { hook: HOOK, phrase: text },
  );
  if (!heard) throw new Error(`Nothing listens, so "${text}" was not heard`);
};
