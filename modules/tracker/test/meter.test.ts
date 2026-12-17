/**
 * The activity meter: active reading time per case. Breaks if time away from the screen (hidden tab,
 * unfocused window, idle reader) counts as reading, a case switch merges two cases' time, or long
 * reading never reaches the server because its interval never closes.
 */
import { ActivityMeter, batchesOf } from "@/modules/tracker/meter";

const CONFIG = { idleMs: 60_000, maxIntervalMs: 300_000 };
const ON = { caseId: "case-a", visible: true, focused: true };

const meter = () => {
  let count = 0;
  return new ActivityMeter(CONFIG, () => `id-${(count += 1)}`);
};

/** Runs one tick per second from `from` to `to` (seconds), with input each tick when `typing`. */
const run = (
  instance: ActivityMeter,
  from: number,
  to: number,
  signals = ON,
  typing = true,
) => {
  const closed = [];
  for (let second = from; second <= to; second += 1) {
    if (typing) instance.input(second * 1000);
    closed.push(...instance.tick(second * 1000, signals));
  }
  return closed;
};

describe("ActivityMeter", () => {
  it("counts active seconds and closes the interval when the tab hides", () => {
    const instance = meter();
    run(instance, 0, 30);
    const closed = instance.tick(31_000, { ...ON, visible: false });
    expect(closed).toHaveLength(1);
    expect(closed[0]).toMatchObject({ caseId: "case-a", activeMs: 30_000 });
  });

  it("stops counting once the reader is idle past the threshold", () => {
    const instance = meter();
    run(instance, 0, 10);
    // No input after 10 s: the interval closes at the first tick past the idle threshold.
    const closed = run(instance, 11, 80, ON, false);
    expect(closed).toHaveLength(1);
    expect(closed[0].activeMs).toBe(69_000);
  });

  it("starts a new interval when the case changes", () => {
    const instance = meter();
    run(instance, 0, 20);
    const closed = run(instance, 21, 40, { ...ON, caseId: "case-b" });
    expect(closed.map((interval) => interval.caseId)).toEqual(["case-a"]);
    expect(instance.close()?.caseId).toBe("case-b");
  });

  it("closes long reading at the interval cap so it is sent while reading goes on", () => {
    const instance = meter();
    const closed = run(instance, 0, 400);
    expect(closed).toHaveLength(1);
    expect(closed[0].activeMs).toBe(300_000);
  });

  it("ends the interval at its last tick when the computer slept, so time away is never reading", () => {
    // Was reported: an interval spanning six hours of sleep, refused by the server as out of range.
    const instance = meter();
    run(instance, 0, 10);
    const sixHours = 6 * 3_600_000;
    instance.input(sixHours);
    const closed = instance.tick(sixHours, ON);
    expect(closed).toHaveLength(1);
    expect(closed[0]).toMatchObject({
      startedAt: new Date(0).toISOString(),
      endedAt: new Date(10_000).toISOString(),
      activeMs: 10_000,
    });
    const next = run(instance, sixHours / 1000 + 1, sixHours / 1000 + 20);
    expect(next).toEqual([]);
    expect(instance.close()?.activeMs).toBe(20_000);
  });

  it("never counts time without a focused window", () => {
    const instance = meter();
    expect(run(instance, 0, 60, { ...ON, focused: false })).toEqual([]);
    expect(instance.close()).toBeNull();
  });
});

describe("batchesOf", () => {
  it("splits the queue into request-sized batches in order", () => {
    expect(batchesOf([1, 2, 3, 4, 5], 2)).toEqual([[1, 2], [3, 4], [5]]);
  });
});
