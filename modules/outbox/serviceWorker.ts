/**
 * Registers the service worker that keeps the app shell for opening the workspace offline.
 *
 * The worker (`public/sw.js`) answers same-origin GET requests from the network and keeps each good
 * answer; without a network it answers from what it kept, and an unknown page gets the kept root
 * page. Requests under `bypassPrefixes` (API, image frames, the dev server's live updates) never
 * pass through it. The cache name and the prefixes travel in the script URL, so this config stays
 * the single source and a changed config registers a new worker.
 */
import { logger } from "@/modules/logger";
import { OUTBOX_CONFIG } from "@/modules/outbox/config";

/**
 * Builds the worker's script URL.
 *
 * @returns The URL with the cache name and every bypass prefix as parameters.
 */
export const serviceWorkerUrl = (): string => {
  const { scriptUrl, cacheName, bypassPrefixes } = OUTBOX_CONFIG.serviceWorker;
  const params = new URLSearchParams({ cache: cacheName });
  bypassPrefixes.forEach((prefix) => params.append("bypass", prefix));
  return `${scriptUrl}?${params}`;
};

/** Registers the worker where the browser has service workers; a failure is logged. */
export const registerServiceWorker = (): void => {
  if (typeof navigator === "undefined" || !("serviceWorker" in navigator))
    return;
  navigator.serviceWorker
    .register(serviceWorkerUrl(), { scope: "/" })
    .catch((error: unknown) =>
      logger.error("service worker registration failed", {}, error),
    );
};
