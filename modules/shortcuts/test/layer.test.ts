/**
 * The keyboard layer: the leader sequence (tap, area, action) with its status-bar hint, the hold
 * reserved for push-to-talk, and tier-1 chords. Breaks if a tap stops arming the leader, if a hold
 * arms it, if typing in a text field fires single-key commands, if the hint stays behind, or if
 * Escape with nothing to dismiss is swallowed and told as a refusal, or if a key meant for an open
 * dialog or menu also runs a workspace command behind it (Escape closing Settings with the menu),
 * or if the push-to-talk chord stops listening only on its own key's release, listens in a text
 * field without a modifier, or does not follow its rebinding.
 */
import {
  createKeyboardLayer,
  type LayerKeyEvent,
} from "@/modules/shortcuts/layer";
import { createStore } from "@/store/configureStore";
import type { UnknownAction } from "@reduxjs/toolkit";
import { commandActions } from "@/modules/command/reducer";
import { shortcutsActions } from "@/modules/shortcuts/reducer";
import { workstationActions } from "@/modules/workstation/reducer";

const key = (
  code: string,
  timeStamp: number,
  extra: Partial<LayerKeyEvent> = {},
): LayerKeyEvent => ({
  code,
  key: code,
  metaKey: false,
  ctrlKey: false,
  altKey: false,
  shiftKey: false,
  repeat: false,
  target: document.body,
  timeStamp,
  preventDefault: jest.fn(),
  ...extra,
});

describe("keyboard layer", () => {
  it("runs Space · D · L (a tap, the area, the action) and clears the hint", () => {
    const store = createStore();
    const layer = createKeyboardLayer(store, true);
    layer.onKeyDown(key("Space", 0));
    layer.onKeyUp(key("Space", 80));
    expect(store.getState().status.ui.leaderHint).toBe("Space · W V R D P S");
    layer.onKeyDown(key("KeyD", 100));
    expect(store.getState().status.ui.leaderHint).toMatch(/^Space D · .*L/);
    layer.onKeyDown(key("KeyL", 120));
    expect(store.getState().status.ui.leaderHint).toBeNull();
    expect(store.getState().command.data.last).toMatchObject({
      id: "dock.resetLayout",
      source: "keyboard",
    });
  });

  it("treats a long hold of Space as push-to-talk, not the leader", () => {
    const store = createStore();
    const layer = createKeyboardLayer(store, true);
    layer.onKeyDown(key("Space", 0));
    layer.onKeyUp(key("Space", 600));
    expect(store.getState().status.ui.leaderHint).toBeNull();
  });

  /**
   * The store with the `voice.listen` switches the layer sent recorded: listening itself fails in
   * this environment (no recogniser), so the switches are what is checked.
   */
  const listenStore = () => {
    const store = createStore();
    const switches: boolean[] = [];
    const dispatch = (action: UnknownAction) => {
      const payload = action.payload as
        { id?: string; args?: { on: boolean } } | undefined;
      if (
        action.type === commandActions.INVOKE.type &&
        payload?.id === "voice.listen"
      )
        switches.push(payload.args?.on as boolean);
      return store.dispatch(action);
    };
    return {
      store,
      switches,
      layerStore: { getState: store.getState, dispatch },
    };
  };

  it("listens while the push-to-talk chord is held, in a text field too, and stops on release", () => {
    const { store, switches, layerStore } = listenStore();
    const layer = createKeyboardLayer(layerStore, true);
    const input = document.createElement("input");
    const press = key("Space", 0, { altKey: true, target: input });
    layer.onKeyDown(press);
    expect(press.preventDefault).toHaveBeenCalled();
    layer.onKeyDown(key("Space", 40, { altKey: true, repeat: true }));
    layer.onKeyUp(key("AltLeft", 900));
    layer.onKeyUp(key("Space", 950));
    expect(switches).toEqual([true, false]);
    expect(store.getState().status.ui.leaderHint).toBeNull();
  });

  it("follows a rebound push-to-talk chord and keeps a plain one out of text fields", () => {
    const { store, switches, layerStore } = listenStore();
    store.dispatch(
      shortcutsActions.SET_BINDING({
        command: "voice.listen",
        binding: { chord: "Backquote" },
      }),
    );
    const layer = createKeyboardLayer(layerStore, true);
    const input = document.createElement("input");
    layer.onKeyDown(key("Backquote", 0, { target: input }));
    expect(switches).toEqual([]);
    layer.onKeyDown(key("Backquote", 10));
    layer.onKeyUp(key("Backquote", 500));
    expect(switches).toEqual([true, false]);
  });

  it("cancels a leader sequence on Escape", () => {
    const store = createStore();
    const layer = createKeyboardLayer(store, true);
    layer.onKeyDown(key("Space", 0));
    layer.onKeyUp(key("Space", 50));
    layer.onKeyDown(key("Escape", 60));
    expect(store.getState().status.ui.leaderHint).toBeNull();
    expect(store.getState().command.data.last).toBeNull();
  });

  it("fires a chord and prevents the browser's default", () => {
    const store = createStore();
    const layer = createKeyboardLayer(store, true);
    const press = key("KeyK", 0, { metaKey: true });
    layer.onKeyDown(press);
    expect(press.preventDefault).toHaveBeenCalled();
    expect(store.getState().command.ui.paletteOpen).toBe(true);
  });

  it("leaves Escape to the page when there is nothing to dismiss", () => {
    const store = createStore();
    const layer = createKeyboardLayer(store, true);
    const press = key("Escape", 0);
    layer.onKeyDown(press);
    expect(press.preventDefault).not.toHaveBeenCalled();
    expect(store.getState().command.data.last).toBeNull();
  });

  it("leaves Space and plain keys to a text field", () => {
    const store = createStore();
    const layer = createKeyboardLayer(store, true);
    const input = document.createElement("input");
    const press = key("Space", 0, { target: input });
    layer.onKeyDown(press);
    layer.onKeyUp(key("Space", 50, { target: input }));
    expect(press.preventDefault).not.toHaveBeenCalled();
    expect(store.getState().status.ui.leaderHint).toBeNull();
  });

  it("leaves Escape to an open menu or popover instead of closing Settings behind it", () => {
    const store = createStore();
    store.dispatch(workstationActions.OPEN_SCREEN("settings"));
    const layer = createKeyboardLayer(store, true);
    const menu = document.createElement("div");
    menu.setAttribute("role", "menu");
    document.body.appendChild(menu);
    const press = key("Escape", 0);
    layer.onKeyDown(press);
    menu.remove();
    expect(press.preventDefault).not.toHaveBeenCalled();
    expect(store.getState().command.data.last).toBeNull();
  });

  it("closes Settings on Escape once no floating surface is open", () => {
    const store = createStore();
    store.dispatch(workstationActions.OPEN_SCREEN("settings"));
    const layer = createKeyboardLayer(store, true);
    const press = key("Escape", 0);
    layer.onKeyDown(press);
    expect(press.preventDefault).toHaveBeenCalled();
    expect(store.getState().command.data.last).not.toBeNull();
  });

  it("gives every key inside a modal dialog to the dialog", () => {
    const store = createStore();
    const layer = createKeyboardLayer(store, true);
    const dialog = document.createElement("div");
    dialog.setAttribute("aria-modal", "true");
    const button = document.createElement("button");
    dialog.appendChild(button);
    document.body.appendChild(dialog);
    const press = key("KeyK", 0, { metaKey: true, target: button });
    layer.onKeyDown(press);
    dialog.remove();
    expect(press.preventDefault).not.toHaveBeenCalled();
    expect(store.getState().command.ui.paletteOpen).toBe(false);
  });
});
