"use client";
/**
 * @file The copy acknowledgement every copy control shares.
 *
 * Writes a payload through the consumer's clipboard writer and holds one flag: whether the last
 * write landed and has not been cleared since. The write and the failure message both belong to
 * the consumer, so every copy control acknowledges in the same honest way without owning copy.
 *
 * Key dependencies: React state.
 */
import { useState } from "react";

/** State and actions returned by {@link useClipboardCopy}. */
export interface ClipboardCopy {
  /**
   * Whether the latest write resolved and was not reset since; drives the copied glyph. Starts
   * `false`, turns `true` only after the write resolves, back to `false` on
   * {@link ClipboardCopy.reset}. A rejected write never sets it.
   */
  isCopied: boolean;
  /**
   * Tries to write `payload`, entering the copied state on success. Returns `void`, never throws
   * and never rejects: a refusal goes to `onCopyFailed`. An empty string is written as is.
   */
  copy: (payload: string) => void;
  /** Clears the copied state (on pointer leave), ready for the next copy; harmless when idle. */
  reset: () => void;
}

/** Options of {@link useClipboardCopy}. */
export interface ClipboardCopyOptions {
  /**
   * Puts the text on the clipboard; resolves once it is there, rejects when it is not. Called
   * synchronously from {@link ClipboardCopy.copy}, so a click handler stays inside the gesture.
   */
  writeToClipboard: (text: string) => Promise<void>;
  /**
   * Called when the clipboard refused the write, so the consumer can say so. The hook owns no
   * copy and no notice stack; without this callback a refusal stays silent, which is acceptable
   * only where the value is on screen for the reader to take by hand.
   */
  onCopyFailed?: (error: unknown) => void;
}

/**
 * Copy state for a copy control. The acknowledgement is a claim about the reader's clipboard,
 * so `isCopied` turns on only after the write resolves, never optimistically on the click.
 *
 * @param options - Writer and optional failure callback; see {@link ClipboardCopyOptions}.
 * @returns A {@link ClipboardCopy}. `copy` and `reset` are fresh closures every render and are
 *   not meant for dependency arrays.
 */
export const useClipboardCopy = (
  options: ClipboardCopyOptions,
): ClipboardCopy => {
  const { writeToClipboard, onCopyFailed } = options;
  const [isCopied, setIsCopied] = useState(false);
  return {
    isCopied,
    copy: (payload: string) => {
      void writeToClipboard(payload).then(
        () => setIsCopied(true),
        (error: unknown) => onCopyFailed?.(error),
      );
    },
    reset: () => setIsCopied(false),
  };
};
