/**
 * The command path: `command/INVOKE` → availability → handler actions, and the button built from
 * a command, and a command of a pane shown in another window of the family. Breaks if a refused
 * command still runs, if a refusal stops saying why, if a button disagrees with its command's
 * availability, or if a viewer command pressed while the viewer has its own window is run (or
 * refused) in a window without the viewer instead of the viewer's window.
 */
import { fireEvent, screen } from "@testing-library/react";
import { CommandButton } from "@/modules/command/commandButton";
import { commandActions } from "@/modules/command/reducer";
import { createStore } from "@/store/configureStore";
import { renderWithStore } from "@/test/renderWithStore";
import { workstationActions } from "@/modules/workstation/reducer";

jest.mock("@/modules/keyimage/uuid", () => ({
  ...jest.requireActual("@/modules/keyimage/uuid"),
  uuidv7: () => "forward-1",
}));

/** An action as it arrives from another window of the family. */
const remote = <TAction extends object>(action: TAction) => ({
  ...action,
  meta: { remote: true },
});

describe("command/INVOKE", () => {
  it("runs an available command's actions and records it", () => {
    const store = createStore();
    store.dispatch(
      commandActions.INVOKE({ id: "dock.toggleRail", source: "keyboard" }),
    );
    expect(store.getState().workstation.ui.railExpanded).toBe(true);
    expect(store.getState().command.data.last).toMatchObject({
      id: "dock.toggleRail",
      source: "keyboard",
      reason: null,
    });
  });

  it("refuses an unavailable command, changes nothing and tells the status bar why", () => {
    const store = createStore();
    store.dispatch(
      commandActions.INVOKE({ id: "dock.focus.viewer", source: "keyboard" }),
    );
    expect(store.getState().workstation.ui.focused).toBe("worklist");
    expect(store.getState().command.data.last?.reason).toBe("noCase");
    expect(store.getState().status.data.messages.at(-1)).toMatchObject({
      key: "commandUnavailable",
      params: { commandId: "dock.focus.viewer", reasonKey: "noCase" },
    });
  });

  it("refuses arguments that do not match the command's schema", () => {
    const store = createStore();
    store.dispatch(
      commandActions.INVOKE({
        id: "dock.close",
        args: { pane: "nowhere" },
        source: "test",
      }),
    );
    expect(store.getState().command.data.last?.reason).toBe("args");
    expect(store.getState().workstation.data.closed).toEqual(["voice"]);
  });

  it("refuses an unknown command", () => {
    const store = createStore();
    store.dispatch(
      commandActions.INVOKE({ id: "nothing.here", source: "test" }),
    );
    expect(store.getState().command.data.last?.reason).toBe("unknown");
  });
});

describe("a command of a pane in another window", () => {
  it("is forwarded and takes the outcome the pane's window sends back", () => {
    const store = createStore();
    store.dispatch(workstationActions.PANE_POPPED("viewer"));
    store.dispatch(
      commandActions.INVOKE({
        id: "viewer.goToSlice",
        args: { slice: 3 },
        source: "voice",
        requestId: "voice-1",
      }),
    );
    expect(store.getState().command.data.last).toBeNull();
    store.dispatch(
      remote(
        commandActions.FORWARD_SETTLED({
          forwardId: "forward-1",
          reason: null,
        }),
      ),
    );
    expect(store.getState().command.data.last).toMatchObject({
      id: "viewer.goToSlice",
      requestId: "voice-1",
      reason: null,
    });
  });

  it("is carried out by the window showing the pane, and ignored by any other", () => {
    const forwarded = remote(
      commandActions.FORWARDED({
        id: "viewer.goToSlice",
        args: { slice: 3 },
        source: "voice",
        pane: "viewer",
        forwardId: "forward-2",
      }),
    );
    const elsewhere = createStore();
    elsewhere.dispatch(workstationActions.PANE_POPPED("viewer"));
    elsewhere.dispatch(forwarded);
    expect(elsewhere.getState().command.data.last).toBeNull();
    const host = createStore();
    host.dispatch(forwarded);
    expect(host.getState().command.data.last).toMatchObject({
      id: "viewer.goToSlice",
      reason: "noCase",
    });
  });
});

describe("CommandButton", () => {
  it("is disabled without a native tooltip when the command cannot run", () => {
    renderWithStore(<CommandButton id={"dock.focus.report"} />);
    const button = screen.getByRole("button", {
      name: "Show or hide the report",
    });
    expect(button).toBeDisabled();
    // The reason shows in the app's hover hint, which Chromium feeds from a disabled button too.
    expect(button).not.toHaveAttribute("title");
  });

  it("invokes its command from the pointer", () => {
    const { store } = renderWithStore(<CommandButton id={"dock.toggleRail"} />);
    fireEvent.click(
      screen.getByRole("button", { name: "Expand or collapse the side bar" }),
    );
    expect(store.getState().command.data.last).toMatchObject({
      id: "dock.toggleRail",
      source: "pointer",
    });
  });
});
