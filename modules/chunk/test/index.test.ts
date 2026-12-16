/**
 * @file Chunk loading: a chunk that fails once is fetched again and the page goes on; one that never
 * loads is announced (so the reader is offered a reload) and its component renders nothing instead
 * of an error.
 */
import {
  CHUNK_LOAD_FAILED_EVENT,
  loadChunk,
  loadComponentChunk,
} from "@/modules/chunk";

/** @returns An error the way webpack names a failed chunk. */
const chunkError = () =>
  Object.assign(new Error("Loading chunk 42 failed."), {
    name: "ChunkLoadError",
  });

describe("loadChunk", () => {
  /** A lossy link must not cost the reader a screen. */
  it("fetches a failed chunk again", async () => {
    const load = jest
      .fn()
      .mockRejectedValueOnce(chunkError())
      .mockResolvedValueOnce("module");
    await expect(loadChunk(load, [0])).resolves.toBe("module");
    expect(load).toHaveBeenCalledTimes(2);
  });

  /** After the last repeat the reload offer must hear of it. */
  it("announces a chunk that never loads", async () => {
    const announced = jest.fn();
    window.addEventListener(CHUNK_LOAD_FAILED_EVENT, announced);
    await expect(
      loadChunk(() => Promise.reject(chunkError()), [0]),
    ).rejects.toThrow("Loading chunk 42 failed.");
    expect(announced).toHaveBeenCalledTimes(1);
    window.removeEventListener(CHUNK_LOAD_FAILED_EVENT, announced);
  });

  /** A bug in the loaded module is no network failure and must surface at once. */
  it("does not repeat other errors", async () => {
    const load = jest.fn().mockRejectedValue(new TypeError("bug"));
    await expect(loadChunk(load, [0, 0])).rejects.toThrow("bug");
    expect(load).toHaveBeenCalledTimes(1);
  });

  /** The page shows the reload offer, never a crashed component. */
  it("gives a component that renders nothing after the last failure", async () => {
    jest.useFakeTimers();
    const loading = loadComponentChunk<object>(() =>
      Promise.reject(chunkError()),
    );
    await jest.runAllTimersAsync();
    const { default: Stand } = await loading;
    expect((Stand as () => null)()).toBeNull();
    jest.useRealTimers();
  });
});
