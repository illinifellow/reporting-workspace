/**
 * @file Electron main process: the desktop shell of the Reporting Workspace.
 *
 * A thin, stable wrapper with no product logic: it opens a native window on a Reporting Workspace
 * URL, and everything the reader sees (sign-in, worklist, viewer, report) is the web app served from
 * that URL. Which build the window shows is decided by the URL alone.
 *
 * Target URL, first match wins ({@link resolveAppUrl}):
 *   1. `WORKSPACE_APP_URL`              — runtime override (local runs, launchers);
 *   2. `electron/target.json` `{ url }` — baked at packaging time by `set-target.js`;
 *   3. {@link DEFAULT_URL}              — the public stand.
 *
 * The self-signed certificate of `next dev --experimental-https` is accepted for `localhost` only;
 * every other origin goes through normal certificate checks, so the sign-in behaves as in a browser.
 *
 * The native application menu (`menu.js`) is drawn from the command list the web app pushes over the
 * preload bridge, so the menu and the command palette show one list.
 *
 * A pane popped out of the dock opens a real second window: the web app calls `window.open` on its
 * own `/pane/<id>` page, which this process lets through as a native child window (same preload,
 * same sandbox); every other `window.open` or `target=_blank` link opens in the system browser.
 *
 * Dependencies: `electron` (app, BrowserWindow, shell, ipcMain) and `./menu`.
 */
const { app, BrowserWindow, shell, ipcMain } = require("electron");
const path = require("path");
const { installApplicationMenu } = require("./menu");

/** The product name the operating system shows: menu, window title, Dock, taskbar. */
const PRODUCT_NAME = "Reporting Workspace";

/** Bundle id, the same as `electron-builder.yml` `appId`. */
const APP_ID = "com.illinifellow.reportingworkspace";

/** Version of the shell, read from the manifest it ships with. */
const { version: PRODUCT_VERSION } = require("../package.json");

// Named before anything reads it: the menu's About, Hide and Quit labels and the user data path.
app.setName(PRODUCT_NAME);
app.setAppUserModelId(APP_ID);

/** The page the shell opens when nothing else is configured. */
const DEFAULT_URL = "https://r.illinifellow.com";

/** Launch argument carrying the shell's version to every window's preload. */
const SHELL_VERSION_ARGUMENT_PREFIX = "--workspace-shell-version=";

/** Path of a pane page on the app's own origin (`/pane/<id>`). */
const PANE_PATH = /^\/pane\/[a-z0-9]+$/i;

/**
 * Reads the target baked at packaging time.
 *
 * @returns {{ url?: string, buildId?: string }} The baked target, or `{}` in an unpackaged run.
 */
const readBakedTarget = () => {
  try {
    return require("./target.json");
  } catch {
    return {};
  }
};

/** The baked target (see `set-target.js`). */
const BAKED_TARGET = readBakedTarget();

/**
 * Resolves the URL the window opens.
 *
 * @returns {string} The runtime override, else the baked target, else {@link DEFAULT_URL}.
 */
const resolveAppUrl = () =>
  process.env.WORKSPACE_APP_URL || BAKED_TARGET.url || DEFAULT_URL;

/** The URL of this launch. */
const APP_URL = resolveAppUrl();

/** Origin of {@link APP_URL}: pane windows are allowed only on it. */
const APP_ORIGIN = new URL(APP_URL).origin;

/** Whether the shell runs against the local dev server (developer tools, certificate, retries). */
const IS_LOCALHOST = new URL(APP_URL).hostname === "localhost";

/** Commit the shell was packaged from (baked), or the `COMMIT_HASH` of an unpackaged run. */
const BUILD_ID = process.env.COMMIT_HASH || BAKED_TARGET.buildId || "";

app.setAboutPanelOptions({
  applicationName: PRODUCT_NAME,
  applicationVersion: PRODUCT_VERSION,
  ...(BUILD_ID ? { version: BUILD_ID } : {}),
});

/**
 * Preferences every window shares: the sandboxed preload bridge and the shell's version for it.
 *
 * @returns {import('electron').WebPreferences} Preferences of a new window.
 */
const windowPreferences = () => ({
  preload: path.join(__dirname, "preload.js"),
  contextIsolation: true,
  nodeIntegration: false,
  sandbox: true,
  spellcheck: true,
  additionalArguments: [`${SHELL_VERSION_ARGUMENT_PREFIX}${PRODUCT_VERSION}`],
});

/** Workstation windows open now (File ▸ New Window, re-activation, single instance). */
const openWindows = new Set();

/**
 * Keeps a window titled with the product name; the page's `<title>` never renames it.
 *
 * @param {import('electron').BrowserWindow} window - The window.
 * @returns {void}
 */
const keepProductTitle = (window) =>
  window.on("page-title-updated", (event) => {
    event.preventDefault();
    if (!window.isDestroyed()) window.setTitle(PRODUCT_NAME);
  });

/**
 * Whether a URL is a pane page of the app's own origin.
 *
 * @param {string} url - URL a page asked to open.
 * @returns {boolean} True for `<app origin>/pane/<id>`.
 */
const isPaneUrl = (url) => {
  try {
    const parsed = new URL(url);
    return parsed.origin === APP_ORIGIN && PANE_PATH.test(parsed.pathname);
  } catch {
    return false;
  }
};

/**
 * Decides what a `window.open` of a page does: a pane page opens as a native child window with the
 * same bridge and sandbox; an http(s) link opens in the system browser; anything else is refused.
 *
 * @param {{ url: string }} details - The request.
 * @returns {import('electron').WindowOpenHandlerResponse} Allow (with window options) or deny.
 */
const handleWindowOpen = ({ url }) => {
  if (isPaneUrl(url))
    return {
      action: "allow",
      overrideBrowserWindowOptions: {
        width: 1200,
        height: 900,
        minWidth: 600,
        minHeight: 400,
        backgroundColor: "#000000",
        title: PRODUCT_NAME,
        webPreferences: windowPreferences(),
      },
    };
  if (/^https?:/i.test(url)) shell.openExternal(url);
  return { action: "deny" };
};

/**
 * Whether a webContents belongs to a workstation window (not a pane window): only those push the
 * application menu.
 *
 * @param {import('electron').WebContents} webContents - The sender.
 * @returns {boolean} True for a workstation window.
 */
const isWorkstationWindow = (webContents) =>
  [...openWindows].some(
    (window) =>
      !window.isDestroyed() && window.webContents.id === webContents.id,
  );

/**
 * The window app-level activations focus: the focused one, else the newest.
 *
 * @returns {import('electron').BrowserWindow | null} The window, or `null` when none is open.
 */
const primaryWindow = () =>
  BrowserWindow.getFocusedWindow() ?? [...openWindows].at(-1) ?? null;

/**
 * Opens a workstation window on {@link APP_URL}. Against the local dev server a failed load is
 * retried every second, so the shell may start before `next dev` is up.
 *
 * @returns {import('electron').BrowserWindow} The window.
 */
const createWindow = () => {
  const window = new BrowserWindow({
    width: 1600,
    height: 1000,
    minWidth: 1000,
    minHeight: 700,
    backgroundColor: "#000000",
    show: false,
    title: PRODUCT_NAME,
    webPreferences: windowPreferences(),
  });
  openWindows.add(window);
  keepProductTitle(window);
  window.once("ready-to-show", () => window.show());
  window.webContents.setWindowOpenHandler(handleWindowOpen);
  window.webContents.on("did-create-window", (paneWindow) => {
    keepProductTitle(paneWindow);
    paneWindow.webContents.setWindowOpenHandler(handleWindowOpen);
  });
  if (IS_LOCALHOST)
    window.webContents.on("did-fail-load", (_event, code) => {
      // -3 is an aborted load (a navigation replaced it), not a server that is down.
      if (code === -3) return;
      setTimeout(() => {
        if (!window.isDestroyed()) window.loadURL(APP_URL);
      }, 1000);
    });
  window.on("closed", () => openWindows.delete(window));
  window.loadURL(APP_URL);
  if (IS_LOCALHOST || process.env.ELECTRON_DEV === "1")
    window.webContents.openDevTools({ mode: "detach" });
  return window;
};

// The dev server's self-signed certificate is accepted for localhost only.
app.on(
  "certificate-error",
  (event, _contents, url, _error, _certificate, callback) => {
    if (new URL(url).hostname === "localhost") {
      event.preventDefault();
      callback(true);
      return;
    }
    callback(false);
  },
);

// One instance: a second launch focuses the window already open.
if (!app.requestSingleInstanceLock()) app.quit();
else {
  app.on("second-instance", () => {
    const window = primaryWindow();
    if (!window) return;
    if (window.isMinimized()) window.restore();
    window.focus();
  });
  app.whenReady().then(() => {
    installApplicationMenu({ createWindow, ipcMain, isWorkstationWindow });
    createWindow();
    app.on("activate", () => {
      if (BrowserWindow.getAllWindows().length === 0) createWindow();
    });
  });
}

app.on("window-all-closed", () => {
  if (process.platform !== "darwin") app.quit();
});
