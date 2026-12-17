/**
 * The service worker's script URL carries its whole configuration: the shell cache, the bypass
 * prefixes and the image cache with its prefix and size cap. Breaks if the image cache's settings
 * stop reaching the worker, or if image answers would be left to the browser (never kept).
 */
import { OUTBOX_CONFIG } from "@/modules/outbox/config";
import { serviceWorkerUrl } from "@/modules/outbox/serviceWorker";

describe("service worker URL", () => {
  it("hands the worker the image cache, its prefix and its cap, and never bypasses images", () => {
    const { images, bypassPrefixes } = OUTBOX_CONFIG.serviceWorker;
    const params = new URL(serviceWorkerUrl(), "https://host").searchParams;
    expect(params.get("imagesPrefix")).toBe(images.prefix);
    expect(params.get("imagesCache")).toBe(images.cacheName);
    expect(Number(params.get("imagesMaxBytes"))).toBe(images.maxBytes);
    expect(params.getAll("bypass")).toEqual(bypassPrefixes);
    expect(
      bypassPrefixes.some((prefix) => images.prefix.startsWith(prefix)),
    ).toBe(false);
  });

  /**
   * The reads a reload needs offline reach the worker as `keep`, and each lies under a bypassed
   * prefix (otherwise the shell rule keeps it already and the entry means nothing).
   */
  it("hands the worker the reads it keeps for an offline reload", () => {
    const { keptReads, bypassPrefixes } = OUTBOX_CONFIG.serviceWorker;
    const params = new URL(serviceWorkerUrl(), "https://host").searchParams;
    expect(params.getAll("keep")).toEqual(keptReads);
    expect(keptReads.length).toBeGreaterThan(0);
    for (const prefix of keptReads)
      expect(bypassPrefixes.some((bypass) => prefix.startsWith(bypass))).toBe(
        true,
      );
  });
});
