/**
 * Setup of the client (jsdom) test project: DOM matchers, and the browser pieces jsdom lacks
 * (`ResizeObserver`, `IntersectionObserver`, `matchMedia`, `BroadcastChannel`, IndexedDB), so
 * components and sagas mount as they do in a browser.
 */
import "@testing-library/jest-dom";
import "fake-indexeddb/auto";

if (typeof globalThis.ResizeObserver === "undefined")
  globalThis.ResizeObserver = class {
    observe() {}
    unobserve() {}
    disconnect() {}
  } as unknown as typeof ResizeObserver;

if (typeof globalThis.IntersectionObserver === "undefined")
  globalThis.IntersectionObserver = class {
    observe() {}
    unobserve() {}
    disconnect() {}
    takeRecords() {
      return [];
    }
  } as unknown as typeof IntersectionObserver;

if (typeof window !== "undefined" && !window.matchMedia)
  window.matchMedia = (query: string) =>
    ({
      matches: false,
      media: query,
      onchange: null,
      addEventListener: () => undefined,
      removeEventListener: () => undefined,
      addListener: () => undefined,
      removeListener: () => undefined,
      dispatchEvent: () => false,
    }) as MediaQueryList;

if (typeof structuredClone === "undefined")
  globalThis.structuredClone = <T>(value: T): T =>
    JSON.parse(JSON.stringify(value)) as T;

/** An in-process `BroadcastChannel`: delivers to every other channel of the same name. */
if (typeof globalThis.BroadcastChannel === "undefined") {
  const channels = new Map<string, Set<EventTarget & { name: string }>>();
  globalThis.BroadcastChannel = class extends EventTarget {
    name: string;
    constructor(name: string) {
      super();
      this.name = name;
      channels.set(name, (channels.get(name) ?? new Set()).add(this));
    }
    postMessage(data: unknown) {
      channels.get(this.name)?.forEach((other) => {
        if (other !== this)
          queueMicrotask(() =>
            other.dispatchEvent(new MessageEvent("message", { data })),
          );
      });
    }
    close() {
      channels.get(this.name)?.delete(this);
    }
  } as unknown as typeof BroadcastChannel;
}

if (typeof Element !== "undefined" && !Element.prototype.scrollIntoView)
  Element.prototype.scrollIntoView = () => undefined;
