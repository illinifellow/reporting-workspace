/**
 * Voice from a finished phrase to the log, through the real store and sagas: the fast path, the
 * planner (its endpoint answered by a stubbed `fetch`), the question, the executor and the journal.
 * Breaks if a phrase does not join the log, a step does not run through `command/INVOKE` (so a
 * command's own availability no longer decides), a refused step is not recorded with its reason or
 * does not cancel the rest of its phrase, a planned or answered step is lost, "cancel" leaves steps
 * waiting, a settled phrase is not written to the outbound journal, or a phrase heard in a Voice
 * pane popped into its own window is carried out there instead of in the main window.
 */
import { waitFor } from "@testing-library/react";
import { listRows } from "@/modules/outbox";
import { createStore } from "@/store/configureStore";
import { voiceActions } from "@/modules/voice/reducer";
import { winsyncActions } from "@/modules/winsync/reducer";
import type { VoicePlan, VoiceUtterance } from "@/modules/voice/types";

/** A finished phrase, now. */
const heard = (text: string) => {
  const at = new Date().toISOString();
  return voiceActions.HEARD({
    text,
    confidence: 0.9,
    startedAt: at,
    endedAt: at,
  });
};

/** The browser's own `fetch` (jsdom has none). */
const ownFetch = globalThis.fetch;

/** Answers `POST /api/voice/plan` with a plan (a minimal answer: jsdom has no `Response`); other
 * requests fail as offline. */
const answerPlan = (plan: Omit<VoicePlan, "rest"> & { rest?: string }) => {
  globalThis.fetch = jest.fn(async (input: RequestInfo | URL) => {
    if (!String(input).includes("/api/voice/plan"))
      throw new TypeError("offline");
    const body = JSON.stringify({
      rest: "",
      ...plan,
      provider: "fake",
      model: "fake",
    });
    return {
      ok: true,
      status: 200,
      headers: { get: () => null },
      text: async () => body,
    } as unknown as Response;
  }) as typeof fetch;
};

/** The log of a store. */
const logOf = (store: ReturnType<typeof createStore>): VoiceUtterance[] =>
  store.getState().voice.data.utterances;

afterEach(() => {
  globalThis.fetch = ownFetch;
});

describe("voice sagas", () => {
  it("runs a control phrase as a command step and journals the phrase", async () => {
    answerPlan({ steps: [], question: null });
    const store = createStore();
    store.dispatch(heard("Dictation mode"));
    await waitFor(() => expect(logOf(store)[0]?.steps[0]?.status).toBe("done"));
    expect(store.getState().voice.data.mode).toBe("dictation");
    expect(logOf(store)[0]).toMatchObject({
      text: "Dictation mode",
      mode: "command",
      steps: [{ commandId: "voice.mode.dictation", source: "fast" }],
    });
    await waitFor(async () =>
      expect(
        (await listRows()).some((row) => row.kind === "voice.utterance"),
      ).toBe(true),
    );
  });

  it("records a refused step with its reason and cancels the rest of the phrase", async () => {
    answerPlan({
      steps: [
        { commandId: "worklist.openFirstUnread" },
        { commandId: "voice.mode.dictation" },
      ],
      question: null,
    });
    const store = createStore();
    store.dispatch(heard("pull my freshest study and begin talking"));
    await waitFor(() =>
      expect(logOf(store)[0]?.steps.map((step) => step.status)).toEqual([
        "failed",
        "cancelled",
      ]),
    );
    expect(logOf(store)[0].steps[0]).toMatchObject({
      source: "ai",
      errorCode: "noUnread",
    });
    expect(store.getState().voice.data.mode).toBe("command");
  });

  it("asks the planner's question and runs the clicked choice", async () => {
    answerPlan({
      steps: [],
      question: {
        text: "Which mode?",
        choices: [
          {
            label: "Dictation",
            steps: [{ commandId: "voice.mode.dictation" }],
          },
          { label: "Commands", steps: [{ commandId: "voice.mode.command" }] },
        ],
      },
    });
    const store = createStore();
    store.dispatch(heard("switch the thing"));
    await waitFor(() =>
      expect(store.getState().voice.data.question?.text).toBe("Which mode?"),
    );
    store.dispatch(voiceActions.ANSWERED({ choice: 0 }));
    await waitFor(() => expect(logOf(store)[0]?.steps[0]?.status).toBe("done"));
    expect(store.getState().voice.data.question).toBeNull();
    expect(store.getState().voice.data.mode).toBe("dictation");
  });

  it("cancels every step still waiting", () => {
    const store = createStore();
    const at = new Date().toISOString();
    store.dispatch(
      voiceActions.UTTERANCE_ADDED({
        id: "u1",
        seq: 0,
        mode: "command",
        text: "x",
        confidence: null,
        startedAt: at,
        endedAt: at,
        steps: [
          {
            id: "s1",
            seq: 0,
            commandId: "report.sign",
            args: null,
            label: "Sign",
            source: "fast",
            status: "pending",
            errorCode: null,
            startedAt: null,
            finishedAt: null,
          },
        ],
      }),
    );
    store.dispatch(voiceActions.CANCEL());
    expect(logOf(store)[0].steps[0].status).toBe("cancelled");
    expect(logOf(store)[0].steps[0].finishedAt).not.toBeNull();
  });

  it("carries out a phrase heard in a popped Voice pane in the main window only", async () => {
    answerPlan({ steps: [], question: null });
    const main = createStore();
    const pane = createStore();
    main.dispatch(winsyncActions.START({ kind: "main" }));
    pane.dispatch(winsyncActions.START({ kind: "pane", pane: "voice" }));
    pane.dispatch(heard("Dictation mode"));
    await waitFor(() => expect(logOf(main)[0]?.steps[0]?.status).toBe("done"));
    expect(main.getState().voice.data.mode).toBe("dictation");
    await waitFor(() => expect(logOf(pane)[0]?.steps[0]?.status).toBe("done"));
    expect(logOf(pane)).toHaveLength(1);
    expect(logOf(main)).toHaveLength(1);
  });
});
