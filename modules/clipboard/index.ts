/**
 * The one way the app writes to the system clipboard.
 *
 * A copied report is pasted into another system, so a copy that failed while the screen said it
 * worked would put stale or empty text there. {@link writeTextToClipboard} therefore throws on every
 * failure, with the reason in its message, and callers must catch it and tell the reader. No store,
 * no strings: usable from sagas and components alike.
 */

/**
 * Puts text on the clipboard.
 *
 * @param text - The text; empty text is refused, since overwriting the reader's clipboard with
 *   nothing is never meant.
 * @returns Resolves once the browser took the text.
 * @throws Error when the text is empty, there is no browser or no writable Clipboard API, the page
 *   does not have focus (browsers refuse then), or the browser refuses the write.
 */
export const writeTextToClipboard = async (text: string): Promise<void> => {
  if (!text)
    throw new Error("Clipboard write refused: there is no text to copy");
  if (typeof window === "undefined")
    throw new Error("Clipboard write refused: no browser");
  if (typeof window.navigator.clipboard?.writeText !== "function")
    throw new Error("Clipboard write refused: no writable Clipboard API");
  if (!document.hasFocus())
    throw new Error(
      "Clipboard write refused: the page does not have focus, and browsers refuse writes then",
    );
  await window.navigator.clipboard.writeText(text);
};
