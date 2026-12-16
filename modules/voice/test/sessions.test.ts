/**
 * Naming a voice session by the open case's patient when the worklist does not hold the case yet
 * (a case opened by its address, before the worklist arrives). Breaks if such a session is titled
 * "No open case" although the case details name the patient, or if the session waits forever for
 * details whose read failed.
 */
import { runSaga, stdChannel } from "redux-saga";
import { patientActions } from "@/modules/patient/reducer";
import type { CaseInfo } from "@/modules/patient/types";
import { patientNameSaga } from "@/modules/voice/sagas/sessions";

const CASE_ID = "0190a0b2-0000-7000-8000-000000000001";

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
        caseId: "0190a0b2-0000-7000-8000-000000000002",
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
