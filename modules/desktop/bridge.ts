/**
 * The desktop shell's bridge as the web app sees it: what the preload (`electron/preload.js`)
 * exposes as `window.workspaceDesktop`. It imports no runtime module, so any module may ask for it.
 */
import type { MenuCommandDescriptor } from "@/modules/desktop/menu";

/** What the shell's preload exposes. */
export interface DesktopBridge {
  isDesktop: true;
  platform: "darwin" | "win32" | "linux";
  /** The shell's release, `null` when unknown. */
  shellVersion: string | null;
  electronVersion: string;
  /** Replaces the native menu's commands. */
  setMenuCommands: (commands: MenuCommandDescriptor[]) => void;
  /** Subscribes to clicks on the menu's commands; returns the unsubscribe. */
  onMenuCommand: (callback: (commandId: string) => void) => () => void;
}

declare global {
  interface Window {
    workspaceDesktop?: DesktopBridge;
  }
}

/**
 * The shell's bridge.
 *
 * @returns The bridge inside the desktop shell, `null` in a browser or on the server.
 */
export const getDesktopBridge = (): DesktopBridge | null =>
  typeof window !== "undefined" && window.workspaceDesktop?.isDesktop
    ? window.workspaceDesktop
    : null;
