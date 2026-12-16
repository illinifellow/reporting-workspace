/**
 * @file One animation frame shared by every floating scrollbar on the page.
 *
 * Part of the floating scrollbar (`components/scrollbar`). Each scrollbar splits its frame work in
 * two: `read` measures, `write` moves the thumbs. If every scrollbar booked a frame of its own, the
 * browser would run read, write, read, write… and lay the page out again after each write. Booked
 * here, all reads of the frame run first and all writes after them, so one frame costs one layout
 * however many scrollers moved.
 *
 * Uses `requestAnimationFrame`. A scrollbar that unmounts with work booked withdraws it; the frame
 * is cancelled once nothing is left in it.
 */

/** One scrollbar's work for a frame, in two halves that never interleave with others. */
export interface FramePass {
  /** Measures only. Runs before any pass writes. */
  read: () => void;
  /** Writes styles and classes only. Runs after every pass has read. */
  write: () => void;
}

/** Passes waiting for the next frame, in booking order. */
const waitingPasses = new Set<FramePass>();
/** The booked frame's handle, or `null` when none is booked. */
let bookedFrame: number | null = null;

/**
 * Runs the frame: every read, then every write. The waiting set is emptied first, so a pass that
 * books itself again from its write (an observer reacting to that write) lands in the next frame.
 *
 * @returns void
 */
const runFrame = () => {
  bookedFrame = null;
  const passes = [...waitingPasses];
  waitingPasses.clear();
  passes.forEach(({ read }) => read());
  passes.forEach(({ write }) => write());
};

/**
 * Books `pass` into the next frame, opening a frame when none is booked. Booking the same pass
 * again before the frame runs changes nothing, so a scroll, a resize and a mutation in one frame
 * cost one read and one write.
 *
 * @param pass - The scrollbar's two halves.
 * @returns void
 */
export const bookFramePass = (pass: FramePass): void => {
  waitingPasses.add(pass);
  bookedFrame ??= requestAnimationFrame(runFrame);
};

/**
 * Withdraws `pass` (its scrollbar unmounts) and cancels the frame when nothing else waits for it.
 *
 * @param pass - The pass given to {@link bookFramePass}.
 * @returns void
 */
export const withdrawFramePass = (pass: FramePass): void => {
  waitingPasses.delete(pass);
  if (waitingPasses.size || bookedFrame === null) return;
  cancelAnimationFrame(bookedFrame);
  bookedFrame = null;
};
