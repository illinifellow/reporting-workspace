/**
 * @file Poll: ticks on its interval while the window is shown, stays quiet while hidden, and ticks
 * at once when the window is shown again.
 */
import { runSaga } from "redux-saga";
import { pollSaga } from "@/modules/poll";

const setVisibility = (state: "visible" | "hidden") => {
  Object.defineProperty(document, "visibilityState", {
    configurable: true,
    get: () => state,
  });
  document.dispatchEvent(new Event("visibilitychange"));
};

describe("pollSaga", () => {
  beforeEach(() => jest.useFakeTimers());
  afterEach(() => {
    jest.useRealTimers();
    setVisibility("visible");
  });

  /** Hidden windows must not refresh; a returning window must not show old data. */
  it("ticks only while visible and at once on return", async () => {
    const ticks: string[] = [];
    setVisibility("visible");
    const task = runSaga(
      { dispatch: (action: { type: string }) => ticks.push(action.type) },
      pollSaga,
      () => ({ type: "tick" }),
      1000,
    );
    await jest.advanceTimersByTimeAsync(2500);
    expect(ticks).toHaveLength(2);
    setVisibility("hidden");
    await jest.advanceTimersByTimeAsync(5000);
    expect(ticks).toHaveLength(2);
    setVisibility("visible");
    await jest.advanceTimersByTimeAsync(0);
    expect(ticks).toHaveLength(3);
    task.cancel();
  });
});
