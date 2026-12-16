/**
 * The state attached to a browser failure line. Breaks if report text or patient details (slice
 * `data`) reach a log, if the open case is missing from the snapshot, or if a failure line stops
 * carrying the snapshot.
 */
import { logger, setFailureSnapshot } from "@/modules/logger";
import { rootReducer } from "@/store/configureStore";
import { buildStoreSnapshot } from "@/store/snapshot";

const initialState = () => rootReducer(undefined, { type: "@@snapshot/init" });

describe("store snapshot", () => {
  afterEach(() => setFailureSnapshot(null));

  it("keeps every slice's view, request and error state and leaves its data out", () => {
    const state = initialState();
    const snapshot = buildStoreSnapshot(state);
    expect(Object.keys(snapshot.slices).sort()).toEqual(
      Object.keys(state).sort(),
    );
    for (const slice of Object.values(snapshot.slices))
      expect(slice).not.toHaveProperty("data");
    expect(snapshot.slices.report).toHaveProperty("requests");
    expect(snapshot.openCaseId).toBeNull();
  });

  it("names the open case", () => {
    const state = initialState();
    const opened = {
      ...state,
      report: {
        ...state.report,
        data: { ...state.report.data, caseId: "case-1" },
      },
    };
    expect(buildStoreSnapshot(opened).openCaseId).toBe("case-1");
  });

  it("attaches the registered snapshot to a browser failure line, and says so when it cannot be built", () => {
    const printed = jest.spyOn(console, "error").mockImplementation(() => {});
    setFailureSnapshot(() => ({ openCaseId: "case-2" }));
    logger.error("save failed", { caseId: "case-2" });
    expect(printed.mock.calls[0][3]).toEqual({
      snapshot: { openCaseId: "case-2" },
    });
    setFailureSnapshot(() => {
      throw new Error("state unreadable");
    });
    logger.error("save failed");
    expect(printed.mock.calls[1][3]).toMatchObject({
      snapshotError: { message: "state unreadable" },
    });
    printed.mockRestore();
  });
});
