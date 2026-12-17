/**
 * The voice log when a session is read from the server while a phrase is still being carried out
 * (the phrase opened another case, whose session already stores it). Breaks if that phrase shows
 * twice in the log (two list items with one key), or if its live copy, which follows its running
 * steps, is replaced by the stored one, or if a phrase delivered to the log again (mirrored from
 * another window) is listed again, or a step delivered twice shows twice (its second copy never
 * updated, a spinner forever).
 */
import { voiceActions, voiceSlice } from "@/modules/voice/reducer";
import type {
  VoiceSession,
  VoiceStep,
  VoiceUtterance,
} from "@/modules/voice/types";

const AT = "2026-12-16T20:00:00.000Z";

/** A phrase of the log. */
const utterance = (
  id: string,
  seq: number,
  live?: boolean,
): VoiceUtterance => ({
  id,
  seq,
  mode: "command",
  text: `phrase ${id}`,
  confidence: 0.9,
  startedAt: AT,
  endedAt: AT,
  steps: [],
  ...(live ? { live: true } : {}),
});

const SESSION: VoiceSession = {
  id: "0190a0b2-0000-7000-8000-00000000000a",
  caseId: null,
  title: "Jane Doe",
  startedAt: AT,
  endedAt: null,
};

describe("voice log on a session read", () => {
  /** A live phrase the server also returns is listed once, as its live copy, after the stored ones. */
  it("lists a phrase both live and stored once", () => {
    let state = voiceSlice.reducer(undefined, { type: "init" });
    state = voiceSlice.reducer(
      state,
      voiceActions.UTTERANCE_ADDED(utterance("live", 0, true)),
    );
    state = voiceSlice.reducer(
      state,
      voiceActions.GET_SESSION_SUCCEEDED({
        session: SESSION,
        utterances: [utterance("older", 0), utterance("live", 1)],
        nextCursor: null,
      }),
    );
    const ids = state.data.utterances.map((entry) => entry.id);
    expect(ids).toEqual(["older", "live"]);
    expect(state.data.utterances[1].live).toBe(true);
    expect(new Set(state.data.utterances.map((entry) => entry.seq)).size).toBe(
      2,
    );
  });

  it("lists a phrase delivered to the log twice once", () => {
    const phrase = utterance("0190a0b2-0000-7000-8000-0000000000c1", 0, true);
    let state = voiceSlice.reducer(
      undefined,
      voiceActions.UTTERANCE_ADDED(phrase),
    );
    state = voiceSlice.reducer(state, voiceActions.UTTERANCE_ADDED(phrase));
    expect(state.data.utterances.map((entry) => entry.id)).toEqual([phrase.id]);
  });

  it("lists a step delivered to its phrase twice once", () => {
    const phrase = utterance("0190a0b2-0000-7000-8000-0000000000c2", 0, true);
    const step = {
      id: "0190a0b2-0000-7000-8000-0000000000d1",
      commandId: "worklist.openCase",
      label: "Opening case",
      source: "fast",
      status: "pending",
    } as unknown as VoiceStep;
    let state = voiceSlice.reducer(
      undefined,
      voiceActions.UTTERANCE_ADDED(phrase),
    );
    for (let delivery = 0; delivery < 2; delivery += 1)
      state = voiceSlice.reducer(
        state,
        voiceActions.STEPS_ADDED({ utteranceId: phrase.id, steps: [step] }),
      );
    expect(state.data.utterances[0].steps.map((entry) => entry.id)).toEqual([
      step.id,
    ]);
  });
});
