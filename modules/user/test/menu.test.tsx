/**
 * The avatar menu built from `modules/user/menu/config.yaml`. Breaks when a declared row is missing from
 * the sheet, the groups lose their hairlines, or a row stops running its command (Sign out does
 * nothing).
 */
import { fireEvent, screen } from "@testing-library/react";
import { USER_MENU } from "@/modules/user/menu/config";
import { UserMenu } from "@/modules/user/menu";
import { createStore } from "@/store/configureStore";
import { renderWithStore } from "@/test/renderWithStore";

const openMenu = (store = createStore()) => {
  const result = renderWithStore(
    <UserMenu trigger={"JD"} label={"John Doe"} placement={"right-end"} />,
    store,
  );
  fireEvent.click(screen.getByRole("button", { name: "John Doe" }));
  return result;
};

describe("UserMenu", () => {
  it("lists every declared row, with a hairline between groups", () => {
    openMenu();
    const rows = USER_MENU.groups.flatMap(({ rows }) => rows);
    expect(screen.getAllByRole("menuitem")).toHaveLength(rows.length);
    expect(screen.getAllByRole("separator", { hidden: true })).toHaveLength(
      USER_MENU.groups.length - 1,
    );
  });

  it("runs a row's command through the command path", () => {
    const store = createStore();
    const dispatched = jest.spyOn(store, "dispatch");
    openMenu(store);
    const signOut = screen.getAllByRole("menuitem").at(-1);
    if (!signOut) throw new Error("the menu has no rows");
    fireEvent.click(signOut);
    expect(dispatched).toHaveBeenCalledWith(
      expect.objectContaining({
        payload: expect.objectContaining({ id: "profile.signOut" }),
      }),
    );
  });
});
