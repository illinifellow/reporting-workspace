/**
 * The command path: `command/INVOKE` → availability → handler actions, and the button built from
 * a command. Breaks if a refused command still runs, if a refusal stops saying why, or if a
 * button disagrees with its command's availability.
 */
import { fireEvent, screen } from "@testing-library/react";
import { CommandButton } from "@/modules/command/commandButton";
import { commandActions } from "@/modules/command/reducer";
import { createStore } from "@/store/configureStore";
import { renderWithStore } from "@/test/renderWithStore";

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

describe("CommandButton", () => {
  it("is disabled with the reason as its title when the command cannot run", () => {
    renderWithStore(<CommandButton id={"dock.focus.report"} />);
    const button = screen.getByRole("button", { name: "Show or hide the report" });
    expect(button).toBeDisabled();
    expect(button).toHaveAttribute(
      "title",
      expect.stringContaining("Open a case"),
    );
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
