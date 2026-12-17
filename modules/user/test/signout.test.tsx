/**
 * The sign-out question. Breaks if signing out ends the session without asking, if Cancel ends it
 * anyway, or if the confirmation does not start the sign-out.
 */
import { act, fireEvent, screen } from "@testing-library/react";
import { userActions } from "@/modules/user/reducer";
import { SignOutConfirm } from "@/modules/user/signout";
import { renderWithStore } from "@/test/renderWithStore";

describe("SignOutConfirm", () => {
  it("asks first and keeps the session on Cancel", () => {
    const { store } = renderWithStore(<SignOutConfirm />);
    expect(screen.queryByText("Sign out?")).toBeNull();
    act(() => {
      store.dispatch(userActions.ASK_SIGN_OUT());
    });
    expect(screen.getByText("Sign out?")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(store.getState().user.ui.signOutAsked).toBe(false);
    expect(store.getState().user.requests.deleteSession).toBe("idle");
  });

  it("starts the sign-out on confirmation", () => {
    const { store } = renderWithStore(<SignOutConfirm />);
    act(() => {
      store.dispatch(userActions.ASK_SIGN_OUT());
    });
    fireEvent.click(screen.getByRole("button", { name: "Sign out" }));
    expect(store.getState().user.ui.signOutAsked).toBe(false);
    expect(store.getState().user.requests.deleteSession).not.toBe("idle");
  });
});
