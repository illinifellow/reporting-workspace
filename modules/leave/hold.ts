/**
 * @file leave/hold — the one move per window that waits for the reader's answer to the leave
 * question (`modules/leave/confirm`). Sagas ask with {@link requestLeave}; the dialog reads
 * {@link isLeaveHeld} through {@link subscribeLeaveHold} and answers with {@link settleLeave}.
 */

/** Settles the held move, or `null` while nothing is held. */
let settle: ((go: boolean) => void) | null = null;
const listeners = new Set<() => void>();
const publish = () => listeners.forEach((listener) => listener());

/**
 * Holds a move that would leave work behind until the reader answers. A newer request drops the
 * one still held.
 *
 * @returns Resolves `true` on Leave, `false` on Stay, Escape, a press outside or a newer request.
 */
export const requestLeave = (): Promise<boolean> =>
  new Promise((resolve) => {
    settle?.(false);
    settle = (go) => {
      settle = null;
      publish();
      resolve(go);
    };
    publish();
  });

/**
 * Answers the held move; does nothing while none is held.
 *
 * @param go - `true` lets the move run, `false` drops it.
 */
export const settleLeave = (go: boolean): void => settle?.(go);

/** @returns Whether a move waits for the reader's answer. */
export const isLeaveHeld = (): boolean => settle !== null;

/**
 * @param listener - Called whenever a move is held or settled.
 * @returns Unsubscribes.
 */
export const subscribeLeaveHold = (listener: () => void): (() => void) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};
