/**
 * @file Electron preload: the small, fixed bridge the web app sees as `window.workspaceDesktop`
 * (typed on the web side by `modules/desktop`).
 *
 * It grants exactly this:
 *  1. ENVIRONMENT — `isDesktop`, `platform`, `electronVersion` and `shellVersion` (the shell's own
 *     release, handed down by the main process as a launch argument, since a sandboxed preload cannot
 *     read the manifest);
 *  2. NATIVE MENU — `setMenuCommands` sends the page's command list for the main process to draw;
 *     `onMenuCommand` reports the id of a clicked item. The page decides, the main process draws.
 *
 * Every channel is a constant listed here; the page can neither name a channel nor reach
 * `ipcRenderer` (context isolation on, node integration off, preload sandboxed).
 *
 * Dependency: `electron` (contextBridge, ipcRenderer).
 */
const { contextBridge, ipcRenderer } = require("electron");

/** Menu channels, the same constants as `menu.js`. */
const MENU_SYNC_CHANNEL = "workspace:menu:sync";
const MENU_COMMAND_CHANNEL = "workspace:menu:command";

/** Launch argument with the shell's version, the same constant as `main.js`. */
const SHELL_VERSION_ARGUMENT_PREFIX = "--workspace-shell-version=";

/**
 * The shell's version from the launch arguments.
 *
 * @returns {string | null} The version, or `null` when the argument is missing or blank.
 */
const readShellVersion = () => {
  const argument = process.argv.find((value) =>
    value.startsWith(SHELL_VERSION_ARGUMENT_PREFIX),
  );
  const version = argument?.slice(SHELL_VERSION_ARGUMENT_PREFIX.length).trim();
  return version || null;
};

contextBridge.exposeInMainWorld("workspaceDesktop", {
  /** `true` inside the shell; absent in a browser. */
  isDesktop: true,
  /** "darwin" | "win32" | "linux". */
  platform: process.platform,
  /** The shell's release, or `null` when unknown. */
  shellVersion: readShellVersion(),
  /** Bundled Electron version, for diagnostics. */
  electronVersion: process.versions.electron,
  /**
   * Replaces the native menu's commands.
   *
   * @param {Array<object>} commands - `{ id, label, menu, section, order, accelerator?, isEnabled }`.
   * @returns {void}
   */
  setMenuCommands: (commands) => ipcRenderer.send(MENU_SYNC_CHANNEL, commands),
  /**
   * Subscribes to clicks on the native menu's commands.
   *
   * @param {(commandId: string) => void} callback - Called with the clicked command's id.
   * @returns {() => void} Removes the subscription.
   */
  onMenuCommand: (callback) => {
    const listener = (_event, commandId) => callback(commandId);
    ipcRenderer.on(MENU_COMMAND_CHANNEL, listener);
    return () => ipcRenderer.removeListener(MENU_COMMAND_CHANNEL, listener);
  },
});
