/**
 * The window family: message shape, mirrored actions, and the main window opening a pane in its
 * own browser window. Breaks if a blocked pop-up is taken for an opened window, or if a mirrored
 * action could bounce back to its sender.
 */
import { settingsActions } from "@/modules/settings/reducer";
import { isWinsyncMessage } from "@/modules/winsync/channel";
import {
  isRemoteAction,
  MIRRORED_ACTION_TYPES,
} from "@/modules/winsync/mirrored";
import { winsyncActions } from "@/modules/winsync/reducer";
import { workstationActions } from "@/modules/workstation/reducer";
import { createStore } from "@/store/configureStore";

describe("winsync", () => {
  it("recognises a message and refuses anything else", () => {
    expect(isWinsyncMessage({ kind: "ping" })).toBe(true);
    expect(isWinsyncMessage("ping")).toBe(false);
    expect(isWinsyncMessage(null)).toBe(false);
  });

  it("mirrors preference changes and marks a received one remote", () => {
    expect(MIRRORED_ACTION_TYPES).toContain(
      settingsActions.SET_PREFERENCE.type,
    );
    expect(isRemoteAction({ type: "x", meta: { remote: true } })).toBe(true);
    expect(isRemoteAction({ type: "x" })).toBe(false);
  });

  it("opens a pane in a real window and records it as popped", () => {
    const opened = { closed: false, focus: jest.fn(), close: jest.fn() };
    const open = jest
      .spyOn(window, "open")
      .mockReturnValue(opened as unknown as Window);
    const store = createStore();
    store.dispatch(winsyncActions.START({ kind: "main" }));
    store.dispatch(workstationActions.POP_OUT("worklist"));
    expect(open).toHaveBeenCalledWith(
      "/pane/worklist",
      expect.any(String),
      expect.stringContaining("popup"),
    );
    expect(store.getState().workstation.data.popped).toEqual(["worklist"]);
    store.dispatch(workstationActions.RETURN_PANE("worklist"));
    expect(opened.close).toHaveBeenCalled();
    expect(store.getState().workstation.data.popped).toEqual([]);
    open.mockRestore();
  });

  it("says so when the browser blocks the window", () => {
    const open = jest.spyOn(window, "open").mockReturnValue(null);
    const store = createStore();
    store.dispatch(winsyncActions.START({ kind: "main" }));
    store.dispatch(workstationActions.POP_OUT("worklist"));
    expect(store.getState().workstation.data.popped).toEqual([]);
    expect(store.getState().status.data.messages.at(-1)?.key).toBe(
      "popupBlocked",
    );
    open.mockRestore();
  });
});
