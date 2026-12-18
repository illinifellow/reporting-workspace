/**
 * Voice from a finished phrase to the log, through the real store and sagas: the fast path, the
 * planner (its endpoint answered by a stubbed `fetch`), the question, the executor and the journal.
 * Breaks if a phrase does not join the log, a step does not run through `command/INVOKE` (so a
 * command's own availability no longer decides), a refused step is not recorded with its reason or
 * does not cancel the rest of its phrase, a planned or answered step is lost, "cancel" leaves steps
 * waiting, a settled phrase is not written to the outbound journal, or a phrase heard in a Voice
 * pane popped into its own window is carried out there instead of in the main window, a phrase
 * heard in one main window is carried out again by a second main window (a second tab, which
 * receives every phrase through the window family's channel), a phrase delivered twice runs
 * twice, "undo" with nothing to take back reads as not understood, or a phrase cancelled while it
 * is being planned is marked as not understood, or a phrase that opened a case whose log loads
 * slowly is missing from that case's log, or a phrase said on a page loaded with no case open
 * starts a second General session instead of joining the one the server keeps (the server refuses
 * it, and every phrase logged in it).
 */
import { waitFor } from "@testing-library/react";
import { listRows } from "@/modules/outbox";
import { createStore } from "@/store/configureStore";
import { userActions, type MeResponse } from "@/modules/user/reducer";
import { voiceActions } from "@/modules/voice/reducer";
import { winsyncActions } from "@/modules/winsync/reducer";
import { workstationActions } from "@/modules/workstation/reducer";
import { worklistActions } from "@/modules/worklist/reducer";
import { selectCurrentListKey } from "@/modules/worklist/selectors";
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
    main.dispatch(workstationActions.PANE_POPPED("voice"));
    pane.dispatch(winsyncActions.START({ kind: "pane", pane: "voice" }));
    pane.dispatch(
      voiceActions.HEARD({ ...heard("Dictation mode").payload, from: "voice" }),
    );
    await waitFor(() => expect(logOf(main)[0]?.steps[0]?.status).toBe("done"));
    expect(main.getState().voice.data.mode).toBe("dictation");
    await waitFor(() => expect(logOf(pane)[0]?.steps[0]?.status).toBe("done"));
    expect(logOf(pane)).toHaveLength(1);
    expect(logOf(main)).toHaveLength(1);
  });

  it("carries a phrase out once in the window that heard it, never again in a second main window", async () => {
    answerPlan({ steps: [], question: null });
    const first = createStore();
    const second = createStore();
    first.dispatch(winsyncActions.START({ kind: "main" }));
    second.dispatch(winsyncActions.START({ kind: "main" }));
    first.dispatch(heard("Dictation mode"));
    await waitFor(() => expect(logOf(first)[0]?.steps[0]?.status).toBe("done"));
    // The second window would carry the mirrored phrase out as its own, and its phrase, mirrored
    // back, would join the first window's log as a second entry running the command again.
    await new Promise((resolve) => setTimeout(resolve, 300));
    expect(logOf(first)).toHaveLength(1);
    expect(logOf(first)[0].steps).toHaveLength(1);
    expect(logOf(second).length).toBeLessThanOrEqual(1);
    expect(
      logOf(second).every((entry) => entry.id === logOf(first)[0].id),
    ).toBe(true);
  });

  it("runs a phrase delivered twice once", async () => {
    answerPlan({ steps: [], question: null });
    const store = createStore();
    const phrase = heard("Dictation mode");
    store.dispatch(phrase);
    store.dispatch(phrase);
    await waitFor(() => expect(logOf(store)[0]?.steps[0]?.status).toBe("done"));
    await new Promise((resolve) => setTimeout(resolve, 300));
    expect(logOf(store)).toHaveLength(1);
    expect(logOf(store)[0].steps).toHaveLength(1);
  });

  it("says there is nothing to take back, not that it did not understand, on an undo with nothing done", async () => {
    answerPlan({ steps: [], question: null });
    const store = createStore();
    store.dispatch(heard("undo that"));
    await waitFor(() =>
      expect(logOf(store)[0]?.notUnderstood?.reason).toBe("nothingToUndo"),
    );
    expect(logOf(store)[0].notUnderstood?.suggestions).toEqual([]);
  });

  it("leaves a phrase cancelled while it is planned unmarked", async () => {
    globalThis.fetch = jest.fn(
      () => new Promise<Response>(() => undefined),
    ) as typeof fetch;
    const store = createStore();
    store.dispatch(heard("frobnicate the quux"));
    await waitFor(() =>
      expect(store.getState().voice.requests.plan).toBe("pending"),
    );
    store.dispatch(heard("cancel"));
    await waitFor(() =>
      expect(store.getState().voice.requests.plan).not.toBe("pending"),
    );
    await new Promise((resolve) => setTimeout(resolve, 200));
    expect(logOf(store)[0].text).toBe("frobnicate the quux");
    expect(logOf(store)[0].notUnderstood).toBeUndefined();
  });

  it("shows the phrase that opened a case in that case's log when the log loads slowly", async () => {
    globalThis.fetch = jest.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (!url.includes("/api/voice/sessions")) throw new TypeError("offline");
      // The opened case's log answers well after the phrase's step is done.
      if (url.includes("caseId="))
        await new Promise((resolve) => setTimeout(resolve, 600));
      const body = JSON.stringify({ sessions: [] });
      return {
        ok: true,
        status: 200,
        headers: { get: () => null },
        text: async () => body,
      } as unknown as Response;
    }) as typeof fetch;
    const store = createStore();
    const caseId = "Ve1kQ2mZpLe";
    store.dispatch(
      worklistActions.GET_CASES_SUCCESS({
        key: selectCurrentListKey(store.getState()),
        query: "",
        cases: [
          {
            id: caseId,
            status: "unread",
            holdUntil: null,
            signedAt: null,
            updatedAt: new Date().toISOString(),
            latestSeq: 0,
            patientName: "Jane Roe",
            sex: "F",
            ageYears: 50,
            accession: "RWA00000001",
            studyDate: "2026-01-01",
            region: "lumbar",
            description: "MRI lumbar spine",
            receivedAt: new Date().toISOString(),
            priorsCount: 0,
            lastPriorDate: null,
          },
        ],
        hasMore: false,
        totals: {},
        refresh: false,
        at: Date.now(),
      } as never),
    );
    store.dispatch(heard("open Jane Roe"));
    await waitFor(
      () => expect(store.getState().voice.data.session?.caseId).toBe(caseId),
      { timeout: 3000 },
    );
    await new Promise((resolve) => setTimeout(resolve, 100));
    expect(
      logOf(store).filter((entry) => entry.text === "open Jane Roe"),
    ).toHaveLength(1);
    expect(logOf(store)[0].steps[0]).toMatchObject({
      commandId: "worklist.openCase",
      status: "done",
    });
  });
  it("joins the General session the server keeps on a page loaded with no case open", async () => {
    const general = {
      id: "01a287bc-a359-73af-9e83-a23b8a86d6ab",
      caseId: null,
      title: "General",
      startedAt: "2026-12-18T06:00:16.444Z",
      endedAt: "2026-12-18T06:00:30.000Z",
    };
    globalThis.fetch = jest.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (!url.includes("/api/voice/sessions")) throw new TypeError("offline");
      const body = JSON.stringify(
        url.includes(general.id)
          ? { session: general, utterances: [], hasMore: false }
          : { sessions: [general] },
      );
      return {
        ok: true,
        status: 200,
        headers: { get: () => null },
        text: async () => body,
      } as unknown as Response;
    }) as typeof fetch;
    const store = createStore();
    store.dispatch(
      userActions.GET_ME_SUCCESS({
        user: { id: "u1", displayName: "Reader" },
        role: "radiologist",
        capabilities: [],
      } as unknown as MeResponse),
    );
    await waitFor(() =>
      expect(store.getState().voice.data.session?.id).toBe(general.id),
    );
    store.dispatch(heard("undo that"));
    await waitFor(() => expect(logOf(store)).toHaveLength(1));
    expect(store.getState().voice.data.session?.id).toBe(general.id);
  });
});
