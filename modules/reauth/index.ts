/**
 * @file Session renewal in place: a request refused with `401` waits while the reader signs in again
 * over the workspace, then goes out again, so the open case, its scroll and the editor's caret stay
 * where they were.
 *
 * ONE RENEWAL PER WINDOW. Every request that meets the lapsed session joins the same pending renewal
 * ({@link awaitSessionRenewal}); the cover (`modules/reauth/cover`) is shown while one is pending.
 *
 * EVERY WINDOW RECOVERS. Windows of the workspace share the session cookie: when the reader signs
 * in under any one cover, that window announces it on the configured `BroadcastChannel` and every
 * other window drops its cover and sends its own refused requests again.
 *
 * Writes already wait in the outbox journal; reads are the requests this module sends again. A path
 * listed under `exempt` in `modules/reauth/config.yaml` (the sign-in itself) keeps its `401`.
 */
import { REAUTH_CONFIG } from "@/modules/reauth/config";
import { isPublicPath } from "@/modules/routes";

/** Message posted on the channel once a window has a session again. */
export const REAUTH_DONE_MESSAGE = "done";

/** The renewal in progress in this window, shared by every request that met the expiry. */
let pendingRenewal: { promise: Promise<void>; resolve: () => void } | null =
  null;

/** Components that show the cover. */
const listeners = new Set<() => void>();

/** This window's end of the channel, opened with the first renewal. */
let channel: BroadcastChannel | null = null;

/** Tells every listener the cover's state changed. */
const notify = () => listeners.forEach((listener) => listener());

/** Ends the pending renewal in this window: the cover drops, the waiting requests go out. */
const settle = () => {
  const renewal = pendingRenewal;
  pendingRenewal = null;
  renewal?.resolve();
  notify();
};

/** Opens the channel once; another window's sign-in settles this window's renewal. */
const listen = () => {
  if (channel || typeof BroadcastChannel === "undefined") return;
  channel = new BroadcastChannel(REAUTH_CONFIG.channel);
  channel.onmessage = (event: MessageEvent) => {
    if (event.data === REAUTH_DONE_MESSAGE) settle();
  };
};

/**
 * Whether a `401` from this path means the session lapsed. Only a signed-in page can lose its
 * session: on a page served without one (the sign-in itself, the error pages) a `401` is simply the
 * answer, so no cover is raised over it.
 *
 * @param path - Same-origin request path, query included.
 * @returns `false` for an exempt path (the sign-in) or while the window shows a page served without a
 *   session, `true` otherwise.
 */
export const isRenewable = (path: string): boolean =>
  !REAUTH_CONFIG.exempt.includes(path.split("?")[0]) &&
  !(typeof window !== "undefined" && isPublicPath(window.location.pathname));

/**
 * Waits until the reader has a session again, starting the renewal (and so the cover) when none is
 * pending.
 *
 * @param signal - Aborts the wait; the promise then rejects with the signal's reason.
 * @returns A promise that resolves once this window or another one signed in.
 */
export const awaitSessionRenewal = (signal?: AbortSignal): Promise<void> => {
  listen();
  if (!pendingRenewal) {
    let resolve: () => void = () => undefined;
    const promise = new Promise<void>((done) => {
      resolve = done;
    });
    pendingRenewal = { promise, resolve };
    notify();
  }
  const { promise } = pendingRenewal;
  if (!signal) return promise;
  return new Promise<void>((resolve, reject) => {
    if (signal.aborted) return reject(signal.reason);
    const onAbort = () => reject(signal.reason);
    signal.addEventListener("abort", onAbort, { once: true });
    promise.then(() => {
      signal.removeEventListener("abort", onAbort);
      resolve();
    });
  });
};

/**
 * Called by the cover once its sign-in succeeded: settles this window's renewal and tells the
 * other windows.
 */
export const completeSessionRenewal = () => {
  channel?.postMessage(REAUTH_DONE_MESSAGE);
  settle();
};

/**
 * @returns Whether a renewal is pending in this window (the cover is shown).
 */
export const isSessionRenewalPending = (): boolean => pendingRenewal !== null;

/**
 * Subscribes to the cover's state, for `useSyncExternalStore`.
 *
 * @param listener - Called whenever a renewal starts or ends.
 * @returns The unsubscribe function.
 */
export const subscribeSessionRenewal = (listener: () => void) => {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
};
