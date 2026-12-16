/**
 * The host operating system, for the few things that follow it rather than the browser: shortcut
 * keys and their labels (⌘ on macOS, Ctrl elsewhere). Inside the desktop shell the shell names the
 * real system; in a browser `navigator` is asked.
 */
import { getDesktopBridge } from "@/modules/desktop/bridge";

/**
 * Whether the app runs on macOS (or iOS).
 *
 * The server test is `window`, not `navigator`: Node defines its own `navigator` naming the machine
 * the server runs on, so a server on a Mac would render ⌘ for a reader on Windows.
 *
 * @returns `true` on macOS, `false` elsewhere, on the server, or when the host is unknown.
 */
export const isMacHost = (): boolean => {
  const desktopPlatform = getDesktopBridge()?.platform;
  if (desktopPlatform) return desktopPlatform === "darwin";
  if (typeof window === "undefined") return false;
  const { platform, userAgent } = window.navigator;
  return /Mac|iPhone|iPad/.test(platform || userAgent);
};
