/**
 * @file Speech for the voice specs: the browser's recogniser replaced by a stand-in that hears the
 * words a test says, while the microphone stays real.
 *
 * Headless Chrome opens the microphone (the `features` project feeds it a recorded clip through
 * Chrome's fake capture device) but its speech service hears nothing there: a recogniser started
 * headless ends with `no-speech` while the microphone's level reaches full scale. So only the
 * recogniser is replaced; the rest of the voice path is the product's own: the microphone and its
 * level meter, the end of a phrase found by the reader's pause in the clip's silence, the matcher,
 * the commands, dictation into the report, the voice log.
 *
 * The stand-in follows the browser's continuous recogniser: `start` begins listening; a phrase the
 * test says arrives as partial text (the first half of its words, then all of them) and stays
 * pending; it becomes final only when the workspace calls `stop`, which it does once the microphone
 * has been quiet for the reader's pause. `stop` and `abort` end the session (`end` event), and the
 * workspace starts the next one, which takes the next phrase said.
 *
 * What breaks the voice specs through this file: a workspace that no longer reads the recogniser's
 * results, never stops a pending phrase on the microphone's silence, or never starts listening again
 * after a phrase.
 */
import { expect, type BrowserContext, type Page } from "@playwright/test";
import { E2E_CONFIG } from "@/e2e/config";

/** The stand-in's state on the page, `window.__e2eSpeech`. */
interface SpeechStandIn {
  /** Queues a phrase; the running recogniser takes it at once, a later one when it starts. */
  say: (text: string) => void;
  /** Phrases delivered as final, in order. */
  heard: string[];
  /** Phrases said and not yet delivered as final. */
  waiting: () => number;
}

/**
 * The stand-in, run in every page before its own scripts. It replaces `SpeechRecognition` and
 * `webkitSpeechRecognition` and keeps its state on `window.__e2eSpeech`.
 */
const standIn = (): void => {
  type Listener = ((event: unknown) => void) | null;
  const queue: string[] = [];
  const heard: string[] = [];
  let active: Recognition | null = null;
  /** One result event in the browser's shape. */
  const resultEvent = (text: string, isFinal: boolean) => ({
    resultIndex: 0,
    results: [
      Object.assign([{ transcript: text, confidence: 0.95 }], { isFinal }),
    ],
  });
  class Recognition {
    lang = "en-US";
    continuous = false;
    interimResults = false;
    maxAlternatives = 1;
    onresult: Listener = null;
    onerror: Listener = null;
    onend: (() => void) | null = null;
    private running = false;
    private pending: string | null = null;
    start(): void {
      this.running = true;
      active = this;
      deliver();
    }
    /** The pending phrase is delivered as final, then the session ends. */
    stop(): void {
      if (!this.running) return;
      this.running = false;
      if (active === this) active = null;
      const text = this.pending;
      this.pending = null;
      if (text) {
        heard.push(text);
        this.onresult?.(resultEvent(text, true));
      }
      setTimeout(() => this.onend?.(), 0);
    }
    /** The session ends at once and the pending phrase is dropped. */
    abort(): void {
      if (!this.running) return;
      this.running = false;
      if (active === this) active = null;
      this.pending = null;
      setTimeout(() => this.onend?.(), 0);
    }
    /**
     * Takes a phrase: half of its words as partial text, then all of them a moment later.
     *
     * @param text - The phrase.
     */
    take(text: string): void {
      this.pending = text;
      const words = text.split(" ");
      this.onresult?.(
        resultEvent(
          words.slice(0, Math.ceil(words.length / 2)).join(" "),
          false,
        ),
      );
      setTimeout(() => {
        if (this.pending === text) this.onresult?.(resultEvent(text, false));
      }, 150);
    }
    get busy(): boolean {
      return this.pending !== null;
    }
  }
  const deliver = () => {
    if (active && !active.busy && queue.length) active.take(queue.shift()!);
  };
  const scope = window as unknown as Record<string, unknown>;
  scope.SpeechRecognition = Recognition;
  scope.webkitSpeechRecognition = Recognition;
  scope.__e2eSpeech = {
    say: (text: string) => {
      queue.push(text);
      deliver();
    },
    heard,
    waiting: () => queue.length + (active?.busy ? 1 : 0),
  };
};

/**
 * Installs the recogniser stand-in on every page of a context, present pages after their next load.
 *
 * @param context - The browser context.
 */
export const installSpeechStandIn = async (
  context: BrowserContext,
): Promise<void> => {
  await context.addInitScript(standIn);
};

/**
 * Says a phrase and waits until the workspace has taken it as a finished phrase (the stand-in
 * delivered it as final, which happens only after the microphone's silence ended it).
 *
 * @param page - The page listening.
 * @param text - The words, as the recogniser would write them.
 * @throws When the phrase is not finished in time: the pause was never detected or the workspace
 *   stopped listening.
 */
export const say = async (page: Page, text: string): Promise<void> => {
  const before = await page.evaluate(
    () =>
      (window as unknown as { __e2eSpeech: SpeechStandIn }).__e2eSpeech.heard
        .length,
  );
  await page.evaluate(
    (phrase) =>
      (window as unknown as { __e2eSpeech: SpeechStandIn }).__e2eSpeech.say(
        phrase,
      ),
    text,
  );
  await expect
    .poll(
      () =>
        page.evaluate(
          () =>
            (window as unknown as { __e2eSpeech: SpeechStandIn }).__e2eSpeech
              .heard.length,
        ),
      { timeout: E2E_CONFIG.timeouts.expect },
    )
    .toBe(before + 1);
};
