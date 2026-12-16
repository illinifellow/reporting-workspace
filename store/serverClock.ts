/**
 * @file The server's clock as this window sees it: the offset between the server's time and the
 * browser's, taken from the `Date` header of every API answer (`modules/http`).
 *
 * A deadline the server sends (the end of a hold after Sign) is counted against the server's time,
 * never the browser's: a browser clock running ahead would end the countdown early and take Reopen
 * away while the server still accepts it, one running behind would keep it after the server refuses.
 *
 * One offset per window, held here. It is `0` until an answer carried a readable `Date` header, and
 * each later one replaces it.
 */

/** Server time minus browser time, in ms; `0` until a `Date` header was read. */
let serverOffsetMs = 0;

/**
 * The `Date` header carries whole seconds, cut down rather than rounded; half a second centres the
 * offset on the second the server stamped.
 */
const HALF_SECOND_MS = 500;

/**
 * Takes the server's time from one answer's `Date` header.
 *
 * @param dateHeader - The header's value (an HTTP date); absent, empty or unreadable leaves the
 *   offset as it was.
 * @param receivedAt - When the answer arrived, browser epoch ms.
 */
export const noteServerDate = (
  dateHeader: string | null | undefined,
  receivedAt: number,
): void => {
  if (!dateHeader) return;
  const serverTime = Date.parse(dateHeader);
  if (Number.isNaN(serverTime)) return;
  serverOffsetMs = serverTime + HALF_SECOND_MS - receivedAt;
};

/**
 * @param browserNow - The browser's time, epoch ms; `Date.now()` by default.
 * @returns The same moment on the server's clock, epoch ms; `browserNow` while no `Date` header has
 *   been read.
 */
export const readServerNow = (browserNow: number = Date.now()): number =>
  browserNow + serverOffsetMs;

/** Forgets the offset, back to `0`; for tests, which share one module instance. */
export const resetServerClock = (): void => {
  serverOffsetMs = 0;
};
