/**
 * Naming a voice session by the open case's patient when the worklist does not hold the case yet
 * (a case opened by its address, before the worklist arrives). Breaks if such a session is titled
 * "No open case" although the case details name the patient, or if the session waits forever for
 * details whose read failed.
 */
import { runSaga, stdChannel } from "redux-saga";
import { patientActions } from "@/modules/patient/reducer";
import type { CaseInfo } from "@/modules/patient/types";
import {
  prependOlder,
  VOICE_INITIAL_STATE,
  voiceActions,
  voiceSlice,
} from "@/modules/voice/reducer";
import {
  ensureSessionSaga,
  patientNameSaga,
  sessionOf,
} from "@/modules/voice/sagas/sessions";
import type { VoiceSession, VoiceUtterance } from "@/modules/voice/types";

const CASE_ID = "Vs1kQ2mZpL1";

/** Case details naming the patient. */
const info = { patient: { displayName: "Jane Doe" } } as unknown as CaseInfo;

/**
 * Runs the saga against a store state of the patient slice.
 *
 * @param patient - The slice's details and request states.
 * @returns The channel actions go through, and the saga's result.
 */
const run = (patient: {
  byCase: Record<string, CaseInfo>;
  requests: Record<string, string>;
}) => {
  const channel = stdChannel();
  const task = runSaga(
    {
      channel,
      getState: () => ({
        patient: {
          data: { byCase: patient.byCase },
          requests: patient.requests,
        },
      }),
      dispatch: () => undefined,
    },
    patientNameSaga,
    CASE_ID,
  );
  return { channel, result: task.toPromise() as Promise<string | undefined> };
};

describe("patientNameSaga", () => {
  /** Details already read name the patient at once. */
  it("names the patient from details already read", async () => {
    const { result } = run({ byCase: { [CASE_ID]: info }, requests: {} });
    await expect(result).resolves.toBe("Jane Doe");
  });

  /** A read still running is waited for, and only this case's answer counts. */
  it("waits for the case's details while they are read", async () => {
    const { channel, result } = run({
      byCase: {},
      requests: { [CASE_ID]: "pending" },
    });
    channel.put(
      patientActions.GET_INFO_SUCCESS({
        caseId: "Vs1kQ2mZpL2",
        info: {
          patient: { displayName: "Someone Else" },
        } as unknown as CaseInfo,
      }),
    );
    channel.put(patientActions.GET_INFO_SUCCESS({ caseId: CASE_ID, info }));
    await expect(result).resolves.toBe("Jane Doe");
  });

  /** A failed read leaves the session unnamed instead of waiting. */
  it("gives up when the details could not be read", async () => {
    const { result } = run({ byCase: {}, requests: { [CASE_ID]: "failure" } });
    await expect(result).resolves.toBeUndefined();
  });
});

/** A stored session of a case (`null`: the General session). */
const stored = (id: string, caseId: string | null): VoiceSession => ({
  id,
  caseId,
  title: caseId ? "Jane Doe" : "General",
  startedAt: "2026-12-17T09:00:00.000Z",
  endedAt: "2026-12-17T09:10:00.000Z",
});

describe("sessionOf", () => {
  const sessions = [
    stored("b", CASE_ID),
    stored("g", null),
    stored("a", "Vs1kQ2mZpL2"),
  ];

  /** Each case keeps one session, so opening the case again continues it. */
  it("finds the case's own session", () => {
    expect(sessionOf(sessions, CASE_ID)?.id).toBe("b");
  });

  /** With no case open, speech goes to the one General session. */
  it("finds the General session for no case", () => {
    expect(sessionOf(sessions, null)?.id).toBe("g");
  });

  /** A case never spoken about has no session yet: a new one starts. */
  it("finds nothing for a case without a session", () => {
    expect(sessionOf(sessions, "Vs1kQ2mZpL3")).toBeUndefined();
  });
});

describe("ensureSessionSaga", () => {
  /** A phrase in the open case's session stays there, however long the pause before it. */
  it("keeps the current session of the open case", () => {
    const saga = ensureSessionSaga("2026-12-20T09:00:00.000Z");
    saga.next();
    saga.next(stored("b", CASE_ID));
    expect(saga.next(CASE_ID).done).toBe(true);
  });

  /** A phrase after the case changed joins that case's stored session, never a new one. */
  it("continues the stored session of another case", () => {
    const saga = ensureSessionSaga("2026-12-20T09:00:00.000Z");
    saga.next();
    saga.next(stored("g", null));
    saga.next(CASE_ID);
    const effect = saga.next([stored("b", CASE_ID)]).value as {
      payload: { args: [{ payload: { id: string } }] };
    };
    expect(effect.payload.args[0].payload.id).toBe("b");
  });
});

describe("earlier phrases", () => {
  const phrase = (seq: number) =>
    ({ id: `u${seq}`, seq, steps: [] }) as unknown as VoiceUtterance;

  /** Earlier phrases go in front, in order, and a phrase already shown is not doubled. */
  it("puts the earlier window in front of the log", () => {
    const joined = prependOlder(
      [phrase(3), phrase(4)],
      [phrase(2), phrase(1), phrase(3)],
    );
    expect(joined.map((each) => each.seq)).toEqual([1, 2, 3, 4]);
  });

  /** The answer for a session no longer current is dropped; `hasMore` follows the answer. */
  it("joins only the current session's window", () => {
    const state = {
      ...VOICE_INITIAL_STATE,
      data: {
        ...VOICE_INITIAL_STATE.data,
        session: stored("b", CASE_ID),
        utterances: [phrase(5)],
        hasMore: true,
      },
    };
    const other = voiceSlice.reducer(
      state,
      voiceActions.GET_OLDER_SUCCEEDED({
        sessionId: "x",
        utterances: [phrase(4)],
        hasMore: false,
      }),
    );
    expect(other.data.utterances).toHaveLength(1);
    const own = voiceSlice.reducer(
      state,
      voiceActions.GET_OLDER_SUCCEEDED({
        sessionId: "b",
        utterances: [phrase(4)],
        hasMore: false,
      }),
    );
    expect(own.data.utterances.map((each) => each.seq)).toEqual([4, 5]);
    expect(own.data.hasMore).toBe(false);
  });
});
