/**
 * @file chunk — loads the parts of the application fetched on demand (code chunks), so a lossy link
 * or a chunk the server stopped serving after a release never leaves a dead screen.
 *
 * A chunk that fails (`ChunkLoadError`) is fetched again after each pause of `retryDelays` in
 * `modules/chunk/config.yaml`; webpack forgets a failed chunk, so each repeat goes to the network.
 * When the last repeat fails too, the failure is announced on {@link CHUNK_LOAD_FAILED_EVENT}; the
 * chunk saga (`modules/chunk/sagas`) turns it into one offer to reload the page. A component whose
 * chunk cannot be loaded resolves to one that renders nothing, so no error text appears in its
 * place. A `ChunkLoadError` that escapes to the window (an `import()` nobody wrapped) is announced
 * the same way.
 *
 * Every `import()` of the application goes through {@link loadChunk} or {@link loadComponentChunk}.
 */
import type { ComponentType } from "react";
import { z } from "zod";
import { parseConfig } from "@/config";
import rawChunkConfig from "@/modules/chunk/config.yaml";

/** The validated configuration. */
export const CHUNK_CONFIG = parseConfig(
  z.object({ retryDelays: z.array(z.number().int().nonnegative()) }).strict(),
  rawChunkConfig,
  "modules/chunk/config.yaml",
);

/** Window event announcing a chunk that could not be loaded; `detail` is the error. */
export const CHUNK_LOAD_FAILED_EVENT = "chunk-load-failed";

/**
 * @param error - Anything thrown.
 * @returns Whether it is a failed chunk load: webpack's `ChunkLoadError`, or its message for a
 *   script or style chunk.
 */
export const isChunkLoadError = (error: unknown): error is Error =>
  error instanceof Error &&
  (error.name === "ChunkLoadError" ||
    /Loading (CSS )?chunk [\w-]+ failed/i.test(error.message));

/**
 * Announces a chunk that will not load, for the offer to reload.
 *
 * @param error - The last failure.
 */
export const announceChunkLoadFailure = (error: Error): void => {
  if (typeof window === "undefined") return;
  window.dispatchEvent(
    new CustomEvent(CHUNK_LOAD_FAILED_EVENT, { detail: error }),
  );
};

/**
 * Loads a chunk, repeating a failed load after each configured pause.
 *
 * @param load - The `import()` to run.
 * @param retryDelays - Pauses before each repeat, in ms; the configured ones by default.
 * @returns The module.
 * @throws The last `ChunkLoadError`, after announcing it; any other error at once.
 */
export const loadChunk = async <Module>(
  load: () => Promise<Module>,
  retryDelays: readonly number[] = CHUNK_CONFIG.retryDelays,
): Promise<Module> => {
  for (let attempt = 0; ; attempt += 1)
    try {
      return await load();
    } catch (error: unknown) {
      if (!isChunkLoadError(error)) throw error;
      if (attempt >= retryDelays.length) {
        announceChunkLoadFailure(error);
        throw error;
      }
      await new Promise((resolve) => setTimeout(resolve, retryDelays[attempt]));
    }
};

/** Stands in for a component whose chunk could not be loaded; the reload offer says why. */
const RendersNothing = () => null;

/**
 * Loads a component chunk for `next/dynamic`.
 *
 * @param load - The `import()` of a module whose default export is the component.
 * @returns The module; after the last failed repeat, a module whose component renders nothing.
 * @throws Any error other than a failed chunk load.
 */
export const loadComponentChunk = <Props>(
  load: () => Promise<{ default: ComponentType<Props> }>,
): Promise<{ default: ComponentType<Props> }> =>
  loadChunk(load).catch((error: unknown) => {
    if (!isChunkLoadError(error)) throw error;
    return { default: RendersNothing as ComponentType<Props> };
  });

/**
 * Listens for chunks that will not load: those announced by {@link loadChunk} and those escaping to
 * the window as an unhandled rejection.
 *
 * @param onFailure - Called with each failure.
 * @returns The function that stops listening.
 */
export const listenForChunkLoadFailures = (
  onFailure: (error: Error) => void,
): (() => void) => {
  if (typeof window === "undefined") return () => undefined;
  const onAnnounced = (event: Event) =>
    onFailure((event as CustomEvent<Error>).detail);
  const onUnhandled = (event: PromiseRejectionEvent) => {
    if (isChunkLoadError(event.reason)) onFailure(event.reason);
  };
  window.addEventListener(CHUNK_LOAD_FAILED_EVENT, onAnnounced);
  window.addEventListener("unhandledrejection", onUnhandled);
  return () => {
    window.removeEventListener(CHUNK_LOAD_FAILED_EVENT, onAnnounced);
    window.removeEventListener("unhandledrejection", onUnhandled);
  };
};
