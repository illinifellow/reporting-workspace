/**
 * The shell: pane states and focus, the saved arrangement, and the side bar as a pane manager.
 * Breaks if focusing a closed pane leaves it closed, if closing the focused pane strands the
 * focus, if a stored shell with junk breaks the load, if the side bar stops saying a pane's
 * state in words, or if it highlights a hidden pane.
 */
import { act, fireEvent, screen, within } from "@testing-library/react";
import { Rail } from "@/modules/workstation/components/rail";
import { PANE_IDS } from "@/modules/workstation/panes";
import { workstationActions } from "@/modules/workstation/reducer";
import { parseSavedShell } from "@/modules/workstation/sagas";
import { createStore } from "@/store/configureStore";
import { renderWithStore } from "@/test/renderWithStore";

describe("pane focus and states", () => {
  it("shows a closed pane when it is focused", () => {
    const store = createStore();
    expect(store.getState().workstation.data.closed).toContain("voice");
    store.dispatch(workstationActions.FOCUS_PANE("voice"));
    expect(store.getState().workstation.data.closed).not.toContain("voice");
    expect(store.getState().workstation.ui.focused).toBe("voice");
  });

  it("moves the focus to an open pane when the focused one closes", () => {
    const store = createStore();
    store.dispatch(workstationActions.FOCUS_PANE("voice"));
    store.dispatch(workstationActions.CLOSE_PANE("voice"));
    expect(store.getState().workstation.ui.focused).toBe("worklist");
    expect(store.getState().status.data.messages.at(-1)).toMatchObject({
      key: "paneClosed",
      params: { paneKey: "voice" },
    });
  });

  it("highlights no pane in the side bar once every pane is hidden", () => {
    const { store } = renderWithStore(<Rail />);
    act(() => {
      for (const pane of PANE_IDS)
        store.dispatch(workstationActions.CLOSE_PANE(pane));
    });
    expect(document.querySelectorAll('[aria-current="true"]')).toHaveLength(0);
  });

  it("orders the dock to expand a collapsed pane when it is focused", () => {
    const store = createStore();
    store.dispatch(workstationActions.SET_FOLDED(["worklist"]));
    store.dispatch(workstationActions.FOCUS_PANE("worklist"));
    expect(store.getState().workstation.ui.command).toMatchObject({
      kind: "expand",
      panelId: "worklist",
    });
  });

  it("keeps the fold to the focus in a narrow window", () => {
    const store = createStore();
    store.dispatch(workstationActions.SET_NARROW(true));
    store.dispatch(workstationActions.SET_FOLDED(["worklist"]));
    store.dispatch(workstationActions.FOCUS_PANE("worklist"));
    expect(store.getState().workstation.ui.command).toBeNull();
  });
});

describe("saved shell", () => {
  it("keeps what is usable of a stored record", () => {
    expect(
      parseSavedShell({
        layout: { root: { kind: "leaf" } },
        closed: ["voice", "nope"],
        popped: "x",
      }),
    ).toEqual({
      layout: { root: { kind: "leaf" } },
      closed: ["voice"],
      popped: [],
    });
    expect(parseSavedShell("junk")).toBeNull();
    expect(parseSavedShell({ layout: 5 })).toEqual({
      layout: null,
      closed: [],
      popped: [],
    });
  });
});

describe("side bar", () => {
  it("lists every pane with its state in words and focuses one on a click", () => {
    const { store } = renderWithStore(<Rail />);
    const workspace = screen.getByRole("navigation");
    expect(
      within(workspace).getAllByRole("button", { name: "Voice" })[0],
    ).toHaveTextContent("closed");
    expect(
      within(workspace).getAllByRole("button", { name: "Viewer" })[0],
    ).toHaveTextContent("no case open");
    fireEvent.click(
      within(workspace).getAllByRole("button", { name: "Voice" })[0],
    );
    expect(store.getState().workstation.ui.focused).toBe("voice");
    expect(store.getState().workstation.data.closed).not.toContain("voice");
  });

  it("opens the settings screen from Settings", () => {
    const { store } = renderWithStore(<Rail />);
    fireEvent.click(screen.getByRole("button", { name: "Settings" }));
    expect(store.getState().workstation.ui.screen).toBe("settings");
  });
});
