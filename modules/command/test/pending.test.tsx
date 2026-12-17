/**
 * Pending commands: a command whose action is running shows a spinner on its button and stays
 * inert, read from its slice's `requests`. Catches a button that can be pressed twice while its
 * request runs, a spinner that changes the button's size, and a spinner that outlives the request.
 */
import type { SVGProps } from "react";
import { render, screen } from "@testing-library/react";
import Button from "@/components/button";
import { CommandButton } from "@/modules/command/commandButton";
import { selectCommandPending } from "@/modules/command/selectors";
import { USER_INITIAL_STATE } from "@/modules/user/reducer";
import { createStore } from "@/store/configureStore";
import { renderWithStore } from "@/test/renderWithStore";

/** @returns A store whose sign-out request is in the given state. */
const storeWithSignOut = (deleteSession: "idle" | "pending") =>
  createStore({
    user: {
      ...USER_INITIAL_STATE,
      requests: { ...USER_INITIAL_STATE.requests, deleteSession },
    },
  });

describe("Button pending state", () => {
  it("keeps the label in place, unseen, under a centred spinner and blocks presses", () => {
    render(<Button state={"loading"}>{"Sign out"}</Button>);
    const button = screen.getByRole("button");
    expect(button).toBeDisabled();
    expect(button).toHaveAttribute("aria-busy", "true");
    expect(button.querySelector("[aria-hidden='true']")).not.toBeNull();
    expect(screen.getByText("Sign out")).toBeInTheDocument();
  });

  it("turns the spinner in the glyph's own box, the glyph held unseen, so the button keeps its size", () => {
    const Glyph = (props: SVGProps<SVGSVGElement>) => (
      <svg data-testid={"glyph"} {...props} />
    );
    render(
      <Button Icon={Glyph} state={"loading"}>
        {"Save"}
      </Button>,
    );
    const glyph = screen.getByTestId("glyph");
    expect(glyph).toHaveAttribute("data-held");
    expect(glyph.parentElement?.children).toHaveLength(2);
    expect(screen.getByRole("button")).toHaveTextContent("Save");
  });
});

describe("command pending", () => {
  it("reads the command's own request status, and false for a command without one", () => {
    const pending = storeWithSignOut("pending").getState();
    expect(selectCommandPending(pending, "profile.signOut")).toBe(true);
    expect(selectCommandPending(pending, "dock.toggleRail")).toBe(false);
    expect(selectCommandPending(pending, "no.such.command")).toBe(false);
    expect(
      selectCommandPending(
        storeWithSignOut("idle").getState(),
        "profile.signOut",
      ),
    ).toBe(false);
  });

  it("shows the spinner on the command's button while its request runs", () => {
    renderWithStore(
      <CommandButton id={"profile.signOut"} variant={"secondary"} />,
      storeWithSignOut("pending"),
    );
    const button = screen.getByRole("button");
    expect(button).toHaveAttribute("aria-busy", "true");
    expect(button).toBeDisabled();
  });

  it("leaves an idle command's button pressable", () => {
    renderWithStore(
      <CommandButton id={"profile.signOut"} variant={"secondary"} />,
      storeWithSignOut("idle"),
    );
    expect(screen.getByRole("button")).not.toHaveAttribute("aria-busy");
  });

  /** The hint goes through the app's hover hint: a native tooltip would show a second one. */
  it("gives a command's button no native tooltip", () => {
    renderWithStore(
      <CommandButton id={"profile.signOut"} />,
      storeWithSignOut("idle"),
    );
    expect(screen.getByRole("button")).not.toHaveAttribute("title");
  });
});
