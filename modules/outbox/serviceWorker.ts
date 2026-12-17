/**
 * Registers the service worker that keeps the app shell for opening the workspace offline.
 *
 * The worker (`public/sw.js`) answers same-origin GET requests from the network and keeps each good
 * answer; without a network it answers from what it kept, and an unknown page gets the kept root
 * page. Requests under `bypassPrefixes` (API, the dev server's live updates) never pass through it,
 * except reads under `keptReads` (the worklist, the case, the user and the settings), which it
 * answers like the shell so a reload without a network still opens the case and its report.
 * DICOMweb answers (`images`) are kept in a cache of their own, served from it first, within a size
 * cap, the least recently viewed leaving first. The cache names, prefixes and cap travel in the
 * script URL, so this config stays the single source and a changed config registers a new worker.
 */
import { logger } from "@/modules/logger";
import { OUTBOX_CONFIG } from "@/modules/outbox/config";

/**
 * Builds the worker's script URL.
 *
 * @returns The URL with the cache names, the image cache's prefix and cap, every bypass prefix and
 *   every kept read as parameters.
 */
export const serviceWorkerUrl = (): string => {
  const { scriptUrl, cacheName, bypassPrefixes, keptReads, images } =
    OUTBOX_CONFIG.serviceWorker;
  const params = new URLSearchParams({
    cache: cacheName,
    imagesPrefix: images.prefix,
    imagesCache: images.cacheName,
    imagesMaxBytes: String(images.maxBytes),
  });
  bypassPrefixes.forEach((prefix) => params.append("bypass", prefix));
  keptReads.forEach((prefix) => params.append("keep", prefix));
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
