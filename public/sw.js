/**
 * Service worker of the workspace: keeps the app shell so the workspace opens without a network.
 *
 * Same-origin GET requests go to the network first; each good answer (2xx, same origin, not
 * redirected) is kept in the cache named by the `cache` parameter of this script's URL. Without a
 * network the kept answer is returned, and a page never kept gets the kept root page. Paths
 * starting with a `bypass` parameter (API answers, live updates) are left to the browser and never
 * kept, except those starting with a `keep` parameter (the reads a reload without a network needs),
 * which are answered like the shell: from the network first, kept, and from the kept answer offline.
 *
 * Images (paths under `imagesPrefix`: DICOMweb metadata and frames) are kept in their own cache so a
 * study once viewed reads offline: answered from the cache first (an image never changes), else
 * from the network and kept. Each kept answer records its size; past `imagesMaxBytes` the least
 * recently used answers are dropped first (a hit is put back at the end of the cache's order). The
 * parameters come from `modules/outbox/config.yaml`.
 */
const params = new URL(self.location.href).searchParams;
const CACHE_NAME = params.get("cache");
const BYPASS_PREFIXES = params.getAll("bypass");
const KEPT_READS = params.getAll("keep");
const IMAGES_PREFIX = params.get("imagesPrefix");
const IMAGES_CACHE = params.get("imagesCache");
const IMAGES_MAX_BYTES = Number(params.get("imagesMaxBytes"));
/** Header a kept image answer carries with its body's size in bytes. */
const SIZE_HEADER = "x-kept-bytes";

/** Bytes the image cache holds; read once from the kept answers, then kept up to date. */
let imageBytes = null;

self.addEventListener("install", () => self.skipWaiting());

self.addEventListener("activate", (event) =>
  event.waitUntil(self.clients.claim()),
);

/**
 * Answers from the network, keeping good answers; falls back to the kept copy.
 *
 * @param {Request} request - The request.
 * @returns {Promise<Response>} The answer.
 */
const answer = async (request) => {
  const cache = await caches.open(CACHE_NAME);
  try {
    const response = await fetch(request);
    if (response.ok && response.type === "basic" && !response.redirected)
      await cache.put(request, response.clone());
    return response;
  } catch (error) {
    const navigation = request.mode === "navigate";
    const kept =
      (await cache.match(request, { ignoreSearch: navigation })) ??
      (navigation ? await cache.match("/") : undefined);
    if (kept) return kept;
    throw error;
  }
};

/**
 * @param {Response} response - A kept image answer.
 * @returns {number} Its recorded size, bytes.
 */
const keptSize = (response) => Number(response.headers.get(SIZE_HEADER)) || 0;

/**
 * Drops the least recently used image answers until the cache holds at most the cap.
 *
 * @param {Cache} cache - The image cache.
 */
const trimImages = async (cache) => {
  const requests = await cache.keys();
  if (imageBytes === null) {
    imageBytes = 0;
    for (const request of requests)
      imageBytes += keptSize(await cache.match(request));
  }
  for (const request of requests) {
    if (imageBytes <= IMAGES_MAX_BYTES) return;
    const kept = await cache.match(request);
    await cache.delete(request);
    imageBytes -= keptSize(kept);
  }
};

/**
 * Answers an image request from the image cache first (moving the hit to the recent end), else
 * from the network, keeping a good answer with its size and trimming the cache to its cap.
 *
 * @param {Request} request - The request.
 * @returns {Promise<Response>} The answer.
 */
const answerImage = async (request) => {
  const cache = await caches.open(IMAGES_CACHE);
  const kept = await cache.match(request);
  if (kept) {
    await cache.delete(request);
    await cache.put(request, kept.clone());
    return kept;
  }
  const response = await fetch(request);
  if (!response.ok || response.type !== "basic" || response.redirected)
    return response;
  const body = await response.clone().arrayBuffer();
  const headers = new Headers(response.headers);
  headers.set(SIZE_HEADER, String(body.byteLength));
  await cache.put(
    request,
    new Response(body, {
      status: response.status,
      statusText: response.statusText,
      headers,
    }),
  );
  if (imageBytes !== null) imageBytes += body.byteLength;
  await trimImages(cache);
  return response;
};

self.addEventListener("fetch", (event) => {
  const { request } = event;
  if (request.method !== "GET" || request.headers.has("range")) return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  if (IMAGES_PREFIX && url.pathname.startsWith(IMAGES_PREFIX)) {
    event.respondWith(answerImage(request));
    return;
  }
  if (KEPT_READS.some((prefix) => url.pathname.startsWith(prefix))) {
    event.respondWith(answer(request));
    return;
  }
  if (BYPASS_PREFIXES.some((prefix) => url.pathname.startsWith(prefix))) return;
  event.respondWith(answer(request));
});
