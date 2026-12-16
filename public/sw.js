/**
 * Service worker of the workspace: keeps the app shell so the workspace opens without a network.
 *
 * Same-origin GET requests go to the network first; each good answer (2xx, same origin, not
 * redirected) is kept in the cache named by the `cache` parameter of this script's URL. Without a
 * network the kept answer is returned, and a page never kept gets the kept root page. Paths
 * starting with a `bypass` parameter (API answers, image frames, live updates) are left to the
 * browser and never kept. The parameters come from `modules/outbox/config.yaml`.
 */
const params = new URL(self.location.href).searchParams;
const CACHE_NAME = params.get("cache");
const BYPASS_PREFIXES = params.getAll("bypass");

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

self.addEventListener("fetch", (event) => {
  const { request } = event;
  if (request.method !== "GET" || request.headers.has("range")) return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  if (BYPASS_PREFIXES.some((prefix) => url.pathname.startsWith(prefix))) return;
  event.respondWith(answer(request));
});
