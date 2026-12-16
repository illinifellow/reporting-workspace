/**
 * @file The native application menu (the macOS menu bar, the window menu on Windows and Linux).
 *
 * The menu is DRAWN here, never authored: the web app derives its command list from its command
 * registry (the list the command palette shows) and pushes flat descriptors over
 * {@link MENU_SYNC_CHANNEL}: id, label, menu, section, order, accelerator, enabled. This module files
 * them into menus, greys what is disabled, and sends a clicked command's id back over
 * {@link MENU_COMMAND_CHANNEL}; the web app runs it as `command/INVOKE` with source `menu`. The main
 * process holds no command list and no availability rule, so the menu and the palette cannot
 * disagree.
 *
 * Authored here is only the skeleton the operating system expects: its own menus and the built-in
 * roles (undo, clipboard, zoom, full screen, windows), which act on the page and cannot come from it.
 * macOS gets the application menu named after the app; Windows and Linux fold its items into File.
 *
 * The menu follows the focused workstation window's list (a pane window pushes none).
 *
 * Dependency: `electron` (app, Menu, BrowserWindow).
 */
const { app, Menu, BrowserWindow } = require("electron");

/**
 * IPC channels of the menu, the same constants as `preload.js` (kept inline on both sides so the
 * sandboxed preload never requires this module).
 *  - sync:    page → main, the command list to draw;
 *  - command: main → page, the id of the clicked command.
 */
const MENU_SYNC_CHANNEL = "workspace:menu:sync";
const MENU_COMMAND_CHANNEL = "workspace:menu:command";

/** Whether the shell runs on macOS (application menu, Services, Speech). */
const IS_MAC = process.platform === "darwin";

/**
 * Menus a command can be filed under, the same ids as the web app's `modules/desktop/config.yaml`.
 */
const COMMAND_MENUS = {
  APP: "app",
  FILE: "file",
  EDIT: "edit",
  VIEW: "view",
  VIEWER: "viewer",
  REPORT: "report",
};

/** Titles of the menus the web app fills, in bar order after the platform's own. */
const COMMAND_MENU_TITLES = { viewer: "Viewer", report: "Report" };

/** The last list each workstation window pushed, by webContents id. */
const descriptorsByWebContentsId = new Map();

/** The list the menu was last drawn from, kept while no workstation window has focus. */
let lastDrawnDescriptors = [];

/**
 * The list of the window that owns the menu now.
 *
 * @returns {Array<object>} The focused workstation window's list, else the last one drawn.
 */
const activeDescriptors = () => {
  const focused = BrowserWindow.getFocusedWindow();
  return (
    (focused && descriptorsByWebContentsId.get(focused.webContents.id)) ??
    lastDrawnDescriptors
  );
};

/**
 * Sends a clicked command's id to the focused window (else the first one).
 *
 * @param {string} commandId - The command's id.
 * @returns {void}
 */
const sendCommand = (commandId) =>
  (
    BrowserWindow.getFocusedWindow() ?? BrowserWindow.getAllWindows()[0]
  )?.webContents.send(MENU_COMMAND_CHANNEL, commandId);

/**
 * The items of one menu from the pushed list, in the declared order, a separator between sections.
 * Enablement is taken as pushed, never decided here.
 *
 * @param {Array<object>} descriptors - The whole list.
 * @param {string} menuId - The menu (see {@link COMMAND_MENUS}).
 * @returns {import('electron').MenuItemConstructorOptions[]} The items, possibly none.
 */
const commandItems = (descriptors, menuId) => {
  const owned = descriptors
    .filter((command) => command.menu === menuId)
    .sort(
      (left, right) => left.section - right.section || left.order - right.order,
    );
  return owned.flatMap((command, index) => [
    ...(index && owned[index - 1].section !== command.section
      ? [{ type: "separator" }]
      : []),
    {
      id: command.id,
      label: command.label,
      accelerator: command.accelerator,
      enabled: command.isEnabled,
      click: () => sendCommand(command.id),
    },
  ]);
};

/**
 * Items with a leading separator when there are any.
 *
 * @param {import('electron').MenuItemConstructorOptions[]} items - Items to append.
 * @returns {import('electron').MenuItemConstructorOptions[]} The items, separated, or none.
 */
const separated = (items) =>
  items.length ? [{ type: "separator" }, ...items] : [];

/**
 * The whole menu: the platform's skeleton with the web app's commands filed in.
 *
 * @param {{ createWindow: () => void, descriptors: Array<object> }} params - Opens a new
 *   workstation window (File ▸ New Window); the active command list.
 * @returns {import('electron').MenuItemConstructorOptions[]} The template.
 */
const buildMenuTemplate = ({ createWindow, descriptors }) => {
  const appCommands = commandItems(descriptors, COMMAND_MENUS.APP);
  const filled = Object.entries(COMMAND_MENU_TITLES).flatMap(
    ([menuId, label]) => {
      const submenu = commandItems(descriptors, menuId);
      return submenu.length ? [{ label, submenu }] : [];
    },
  );
  return [
    ...(IS_MAC
      ? [
          {
            label: app.name,
            submenu: [
              { role: "about" },
              ...separated(appCommands),
              { type: "separator" },
              { role: "services" },
              { type: "separator" },
              { role: "hide" },
              { role: "hideOthers" },
              { role: "unhide" },
              { type: "separator" },
              { role: "quit" },
            ],
          },
        ]
      : []),
    {
      label: "File",
      submenu: [
        {
          label: "New Window",
          accelerator: "CmdOrCtrl+N",
          click: () => createWindow(),
        },
        ...separated(commandItems(descriptors, COMMAND_MENUS.FILE)),
        { type: "separator" },
        { role: "close" },
        ...(IS_MAC
          ? []
          : [
              ...separated(appCommands),
              { type: "separator" },
              { role: "quit" },
            ]),
      ],
    },
    {
      label: "Edit",
      submenu: [
        { role: "undo" },
        { role: "redo" },
        { type: "separator" },
        { role: "cut" },
        { role: "copy" },
        { role: "paste" },
        { role: "pasteAndMatchStyle" },
        { role: "delete" },
        { role: "selectAll" },
        ...separated(commandItems(descriptors, COMMAND_MENUS.EDIT)),
        ...(IS_MAC
          ? [
              { type: "separator" },
              {
                label: "Speech",
                submenu: [{ role: "startSpeaking" }, { role: "stopSpeaking" }],
              },
            ]
          : []),
      ],
    },
    {
      label: "View",
      submenu: [
        ...commandItems(descriptors, COMMAND_MENUS.VIEW),
        { type: "separator" },
        { role: "reload" },
        { role: "forceReload" },
        { type: "separator" },
        { role: "resetZoom" },
        { role: "zoomIn" },
        { role: "zoomOut" },
        { type: "separator" },
        { role: "togglefullscreen" },
        { type: "separator" },
        { role: "toggleDevTools" },
      ],
    },
    ...filled,
    {
      label: "Window",
      role: "window",
      submenu: [
        { role: "minimize" },
        { role: "zoom" },
        ...(IS_MAC
          ? [
              { type: "separator" },
              { role: "front" },
              { type: "separator" },
              { role: "window" },
            ]
          : [{ role: "close" }]),
      ],
    },
    ...(IS_MAC
      ? []
      : [
          {
            role: "help",
            submenu: [{ label: `About ${app.name}`, role: "about" }],
          },
        ]),
  ];
};

/**
 * Installs the menu and keeps it in step with the focused workstation window's list. Draws the
 * skeleton at once (the menu is never empty while the page starts), then again on every push from a
 * workstation window and on every focus change. Call once after `app.whenReady()`.
 *
 * @param {object} params
 * @param {() => void} params.createWindow - Opens a new workstation window.
 * @param {import('electron').IpcMain} params.ipcMain - The main process IPC.
 * @param {(webContents: import('electron').WebContents) => boolean} params.isWorkstationWindow -
 *   Whether a sender is a workstation window (a pane window never replaces the menu).
 * @returns {void}
 */
const installApplicationMenu = ({
  createWindow,
  ipcMain,
  isWorkstationWindow,
}) => {
  const rebuild = () => {
    const descriptors = activeDescriptors();
    lastDrawnDescriptors = descriptors;
    Menu.setApplicationMenu(
      Menu.buildFromTemplate(buildMenuTemplate({ createWindow, descriptors })),
    );
  };
  ipcMain.on(MENU_SYNC_CHANNEL, (event, commands) => {
    if (!isWorkstationWindow(event.sender)) return;
    descriptorsByWebContentsId.set(
      event.sender.id,
      Array.isArray(commands) ? commands : [],
    );
    event.sender.once("destroyed", () =>
      descriptorsByWebContentsId.delete(event.sender.id),
    );
    rebuild();
  });
  app.on("browser-window-focus", rebuild);
  rebuild();
};

module.exports = {
  installApplicationMenu,
  MENU_SYNC_CHANNEL,
  MENU_COMMAND_CHANNEL,
};
