/**
 * @file The shared frame of the floating scrollbars.
 *
 * Every mounted scrollbar books its reads and writes into one frame. These tests fail when a read
 * follows a write (the page is laid out once per scroller, which made scrolling the workstation
 * stutter), when one scrollbar's work runs twice in a frame, or when an unmounted scrollbar's work
 * still runs or blocks the others.
 */
import {
  bookFramePass,
  withdrawFramePass,
  type FramePass,
} from "@/components/scrollbar/frames";

let pendingFrames: FrameRequestCallback[] = [];

/**
 * A pass that logs its halves.
 *
 * @param name - Label written to the log.
 * @param log - Log the halves append to.
 * @returns The pass.
 */
const loggingPass = (name: string, log: string[]): FramePass => ({
  read: () => log.push(`${name}:read`),
  write: () => log.push(`${name}:write`),
});

/** Runs the frames booked so far. */
const flushFrames = () => {
  const frames = pendingFrames;
  pendingFrames = [];
  frames.forEach((frame) => frame(0));
};

describe("shared scrollbar frame", () => {
  beforeEach(() => {
    pendingFrames = [];
    jest
      .spyOn(globalThis, "requestAnimationFrame")
      .mockImplementation((frame) => pendingFrames.push(frame));
    jest
      .spyOn(globalThis, "cancelAnimationFrame")
      .mockImplementation(() => void (pendingFrames = []));
  });

  afterEach(() => jest.restoreAllMocks());

  /** Every read precedes every write; fails when a layout is read after a write. */
  it("runs every scrollbar's read before any scrollbar's write", () => {
    const log: string[] = [];
    ["first", "second", "third"].forEach((name) =>
      bookFramePass(loggingPass(name, log)),
    );
    flushFrames();
    expect(log).toEqual([
      "first:read",
      "second:read",
      "third:read",
      "first:write",
      "second:write",
      "third:write",
    ]);
  });

  /** Several triggers in one frame run once; fails when a pass runs twice. */
  it("runs a pass booked several times once", () => {
    const log: string[] = [];
    const pass = loggingPass("only", log);
    bookFramePass(pass);
    bookFramePass(pass);
    bookFramePass(pass);
    flushFrames();
    expect(log).toEqual(["only:read", "only:write"]);
  });

  /** A withdrawn pass is dropped and the rest still run; fails when it runs or blocks the others. */
  it("drops a withdrawn pass and runs the remaining ones", () => {
    const log: string[] = [];
    const leaving = loggingPass("leaving", log);
    bookFramePass(leaving);
    bookFramePass(loggingPass("staying", log));
    withdrawFramePass(leaving);
    flushFrames();
    expect(log).toEqual(["staying:read", "staying:write"]);
  });
});
