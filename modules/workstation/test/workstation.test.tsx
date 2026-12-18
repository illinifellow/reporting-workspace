/**
 * The shell: pane states and focus, the saved arrangement, and the side bar as a pane manager.
 * Breaks if focusing a closed pane leaves it closed, if closing the focused pane strands the
 * focus, if a stored shell with junk breaks the load, if the side bar stops saying a pane's
 * state in words, if it highlights a hidden pane, or if the welcome screen tells a reader with
 * an open case to pick one.
 */
import { act, fireEvent, screen, within } from "@testing-library/react";
import { Rail } from "@/modules/workstation/components/rail";
import { outboxActions } from "@/modules/outbox/reducer";
import type { OutboxItem } from "@/modules/outbox/journal";
import {
  selectSyncMark,
  selectSyncStatus,
} from "@/modules/workstation/selectors";
import { PANE_IDS } from "@/modules/workstation/panes";
import { workstationActions } from "@/modules/workstation/reducer";
import { parseSavedShell } from "@/modules/workstation/sagas";
import { createStore } from "@/store/configureStore";
import { userActions } from "@/modules/user/reducer";
import { renderWithStore } from "@/test/renderWithStore";
import { resolveWelcomeState } from "@/modules/workstation/components/welcome";
import type { CaseInfo } from "@/modules/patient/types";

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

  it("greys the side bar items of hidden panes and lights none of them", () => {
    const { store } = renderWithStore(<Rail />);
    act(() => {
      for (const pane of PANE_IDS)
        store.dispatch(workstationActions.CLOSE_PANE(pane));
    });
    expect(document.querySelectorAll('[aria-current="true"]')).toHaveLength(0);
    const workspace = screen.getByRole("navigation");
    for (const name of ["Worklist", "Voice"])
      expect(
        within(workspace).getAllByRole("button", { name })[0].className,
      ).toMatch(/_dim/);
  });

  it("outlines a pane while its side bar item is pointed at, and only then", () => {
    const { store } = renderWithStore(<Rail />);
    const item = within(screen.getByRole("navigation")).getAllByRole("button", {
      name: "Worklist",
    })[0];
    fireEvent.pointerEnter(item);
    expect(store.getState().workstation.ui.previewPane).toBe("worklist");
    fireEvent.pointerLeave(item);
    expect(store.getState().workstation.ui.previewPane).toBeNull();
  });

  it("listens on a microphone click without touching the voice pane, and stops on a second", () => {
    // A browser that can recognise speech and open a microphone (jsdom can do neither).
    Object.assign(window, {
      webkitSpeechRecognition: class {
        start() {}
        stop() {}
        abort() {}
      },
    });
    Object.defineProperty(navigator, "mediaDevices", {
      configurable: true,
      value: { getUserMedia: async () => ({ getTracks: () => [] }) },
    });
    const { store } = renderWithStore(<Rail />);
    const closed = store.getState().workstation.data.closed;
    // Two rail items read "Voice": the pane and the microphone, which alone carries a pressed state.
    const microphone = screen
      .getAllByRole("button", { name: "Voice" })
      .find((button) => button.hasAttribute("aria-pressed"))!;
    fireEvent.pointerDown(microphone, { button: 0 });
    fireEvent.pointerUp(microphone);
    expect(store.getState().workstation.ui.listening).toBe(true);
    expect(microphone).toHaveAttribute("aria-pressed", "true");
    expect(store.getState().workstation.data.closed).toEqual(closed);
    fireEvent.pointerDown(microphone, { button: 0 });
    fireEvent.pointerUp(microphone);
    expect(store.getState().workstation.ui.listening).toBe(false);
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
    const store = createStore();
    store.dispatch(
      userActions.GET_ME_SUCCESS({
        user: {
          id: "u",
          displayName: "John Doe",
          handle: "john.doe",
          title: null,
          organization: null,
          avatarSeed: "s",
          timezone: null,
        },
        role: "radiologist",
        capabilities: [],
        allCapabilities: [],
      }),
    );
    renderWithStore(<Rail />, store);
    fireEvent.click(screen.getByRole("button", { name: "Settings" }));
    expect(store.getState().workstation.ui.screen).toBe("settings");
  });

  /** Settings is a role-guarded command: before the role is known it stays inert. */
  it("keeps Settings inert until the role is known", () => {
    const { store } = renderWithStore(<Rail />);
    fireEvent.click(screen.getByRole("button", { name: "Settings" }));
    expect(store.getState().workstation.ui.screen).toBe("workspace");
  });
});

describe("sync mark", () => {
  /** A journal item in a given state; only the state matters to the mark. */
  const item = (state: string) => ({ state }) as unknown as OutboxItem;

  it("marks work in flight first, then trouble, then work waiting, and saved when nothing waits", () => {
    const store = createStore();
    expect(selectSyncMark(store.getState())).toBe("saved");
    store.dispatch(outboxActions.LOADED([item("waiting")]));
    expect(selectSyncMark(store.getState())).toBe("waiting");
    store.dispatch(outboxActions.CONNECTION_CHANGED("offline"));
    expect(selectSyncMark(store.getState())).toBe("offline");
    store.dispatch(outboxActions.LOADED([item("waiting"), item("failed")]));
    expect(selectSyncMark(store.getState())).toBe("failed");
    store.dispatch(outboxActions.LOADED([item("failed"), item("sending")]));
    expect(selectSyncMark(store.getState())).toBe("sending");
  });

  /* Pins the status mark each journal state draws: a still positive dot when all is saved, a
     breathing one while work waits, the turning ring while it goes, danger on a refusal, warning
     offline. Breaks if the rail would show a calm dot over unsent work or green over trouble. */
  it("maps every journal state to the status mark the Sync item shows", () => {
    const store = createStore();
    const mark = () => selectSyncStatus(store.getState()).mark;
    expect(selectSyncStatus(store.getState())).toEqual({
      word: "saved",
      mark: "ok",
    });
    store.dispatch(outboxActions.LOADED([item("waiting")]));
    expect(mark()).toBe("pending");
    store.dispatch(outboxActions.LOADED([item("sending")]));
    expect(mark()).toBe("busy");
    store.dispatch(outboxActions.LOADED([item("failed")]));
    expect(mark()).toBe("error");
    store.dispatch(outboxActions.LOADED([]));
    store.dispatch(outboxActions.CONNECTION_CHANGED("offline"));
    expect(mark()).toBe("offline");
    store.dispatch(outboxActions.CONNECTION_CHANGED("online"));
    expect(mark()).toBe("ok");
  });
});

describe("welcome screen state", () => {
  const info: CaseInfo = {
    patient: {
      id: "p-1",
      displayName: "Ada Lovelace",
      sex: "F",
      birthDate: "1980-01-01",
      ageYears: 46,
      weightKg: 60,
      clinicalHistory: "",
    },
    target: {
      id: "s-1",
      studyInstanceUid: "1.2.3",
      accession: "A-1",
      studyDate: "2026-12-01",
      region: "lumbar",
      modality: "MR",
      description: "MR lumbar spine",
    },
    priors: [],
  };
  // Without an open case the screen asks to pick one; a stale read must not leak a case into it.
  it("stands for no case while none is open", () => {
    expect(resolveWelcomeState(null, info)).toEqual({ kind: "noCase" });
  });
  // An open case with every pane out of view is named, so the reader is not told to pick a case.
  it("names the open case once its details are read", () => {
    expect(resolveWelcomeState("case-1", info)).toEqual({
      kind: "case",
      patient: "Ada Lovelace",
      study: "MR lumbar spine",
    });
  });
  // While the case is still opening (details not read yet) it is still an open case, unnamed.
  it("keeps the open-case state, unnamed, while the details load", () => {
    expect(resolveWelcomeState("case-1", undefined)).toEqual({
      kind: "case",
      patient: null,
      study: null,
    });
  });
});
