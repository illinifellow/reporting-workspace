/**
 * @file The reload offer: the first chunk that will not load puts one sticky notice with a reload
 * button on the stack, so the reader is told why a part of the screen is missing.
 */
import { announceChunkLoadFailure } from "@/modules/chunk";
import { createStore } from "@/store/configureStore";

describe("reload offer", () => {
  /** Without it a missing chunk leaves a silent hole in the screen. */
  it("posts one sticky notice with a reload button", async () => {
    const store = createStore();
    announceChunkLoadFailure(new Error("Loading chunk 7 failed."));
    await new Promise((resolve) => setTimeout(resolve, 0));
    announceChunkLoadFailure(new Error("Loading chunk 8 failed."));
    await new Promise((resolve) => setTimeout(resolve, 0));
    const offers = store
      .getState()
      .notices.data.notices.filter((notice) => notice.button);
    expect(offers).toHaveLength(1);
    expect(offers[0]).toMatchObject({ kind: "error", sticky: true });
  });
});
