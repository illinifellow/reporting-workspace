/**
 * @file The action menu: opening, running a command, refusing what is unavailable, choosing a value.
 *
 * Fails when a command runs twice or leaves the menu standing over the pane, when an empty menu
 * opens, when a disabled entry or option still acts, or when a choice does not report the picked
 * value and close the whole menu.
 */
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import ActionMenu, { type MenuEntry } from "@/components/actionmenu";

/**
 * Renders a menu with the default trigger.
 *
 * @param entries - The entries.
 * @returns The trigger button.
 */
const renderMenu = (entries: MenuEntry[]) => {
  render(
    <ActionMenu entries={entries} ariaLabel={"More"} hint={"More actions"} />,
  );
  return screen.getByRole("button", { name: "More" });
};

describe("ActionMenu", () => {
  /** The trigger opens the sheet; fails when the entries never show. */
  it("opens its entries on a press of the trigger", () => {
    fireEvent.click(
      renderMenu([{ id: "a", label: "Archive", onSelect: jest.fn() }]),
    );
    expect(
      screen.getByRole("menuitem", { name: "Archive" }),
    ).toBeInTheDocument();
  });

  /** A command runs once and closes the menu; fails on a second run or a sheet left open. */
  it("runs a command once and closes", async () => {
    const onSelect = jest.fn();
    fireEvent.click(renderMenu([{ id: "a", label: "Archive", onSelect }]));
    fireEvent.click(screen.getByRole("menuitem", { name: "Archive" }));
    expect(onSelect).toHaveBeenCalledTimes(1);
    // The sheet unmounts once its exit motion has played.
    await waitFor(() => expect(screen.queryByRole("menuitem")).toBeNull());
  });

  /** No entries: the trigger is inert; fails when an empty sheet opens. */
  it("keeps an empty menu shut", () => {
    const trigger = renderMenu([]);
    expect(trigger).toHaveAttribute("aria-disabled", "true");
    fireEvent.click(trigger);
    expect(screen.queryByRole("menu")).toBeNull();
  });

  /** A disabled entry is listed but never runs; fails when it acts. */
  it("lists a disabled entry without running it", () => {
    const onSelect = jest.fn();
    fireEvent.click(
      renderMenu([
        {
          id: "a",
          label: "Archive",
          onSelect,
          disabled: true,
          hint: "Nothing to archive",
        },
      ]),
    );
    const entry = screen.getByRole("menuitem", { name: "Archive" });
    expect(entry).toHaveAttribute("aria-disabled", "true");
    fireEvent.click(entry);
    expect(onSelect).not.toHaveBeenCalled();
  });

  /** A choice shows its value, picks a new one and closes; fails when the pick is lost or repeated. */
  it("shows a choice's value, reports a new pick and closes", async () => {
    const onChange = jest.fn();
    fireEvent.click(
      renderMenu([
        {
          id: "size",
          label: "Size",
          choice: {
            options: {
              small: { label: "Small" },
              large: { label: "Large" },
              huge: { label: "Huge", disabled: true },
            },
            value: "small",
            onChange,
          },
        },
      ]),
    );
    const row = screen.getByRole("menuitem", { name: /Size/ });
    expect(row).toHaveTextContent("Small");
    fireEvent.click(row);
    fireEvent.click(screen.getByRole("menuitemradio", { name: "Huge" }));
    expect(onChange).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("menuitemradio", { name: "Large" }));
    expect(onChange).toHaveBeenCalledWith("large");
    // The sheet unmounts once its exit motion has played.
    await waitFor(() => expect(screen.queryByRole("menuitem")).toBeNull());
  });
});
