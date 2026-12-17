/**
 * The universal dropdown and the three pieces it is assembled from — the surface,
 * the row and the divider — which consumers also compose directly to build the
 * command palette and the application menu.
 *
 * The guarantee that matters most is the empty and disabled behaviour. An empty
 * menu disables its trigger, advertises no popup and opens onto nothing when
 * pressed. A menu that opened empty, or a disabled row that still fired, offers
 * the reader an action the workspace will refuse, and the refusal surfaces later
 * and elsewhere, if at all.
 *
 * The second guarantee is that no control here emits a native `title`. Native
 * tooltips are replaced product-wide by the status-bar hint; a reappearing one
 * floats over the pane, cannot be dismissed, and duplicates what the status bar
 * already says. The trigger's accessible name comes from `aria-label` alone, and
 * the hint — including the separate empty-state hint — is what reaches the status
 * bar after the dwell. Both the label and the hints are passed in by the call site.
 *
 * `MenuRow` is a plain button underneath, so it forwards role, type, disabled and
 * aria attributes through: that is what lets a consumer build a radio group or put
 * a submit row inside a form without the row knowing which consumer it is in.
 *
 * Harness: the hint tests run on fake timers to cross the dwell delay, and each
 * drains its pending timers before restoring real ones.
 */

import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import {
  HoverHintProvider as HoverHintProvider,
  HOVER_HINT_DWELL_MS as HOVER_HINT_DWELL_MS,
} from "@/components/hoverHint";
import { ActiveHint, ACTIVE_HINT_TESTID } from "@/test/activeHint";
import Menu, {
  MenuDivider,
  MenuRow,
  MenuSurface,
  type MenuItem,
} from "@/components/menu";

const items: MenuItem[] = [
  { id: "a", label: "Action A", onSelect: () => undefined },
];

/** The menu's trigger, hint, empty state and disabled items. */
describe("Menu", () => {
  /** Pins no native title and an `aria-label` name; fails when a title returns. */
  it("emits no native title on the trigger; its accessible name comes from aria-label", () => {
    render(
      <Menu items={items} ariaLabel={"Case actions"} hint={"Do things"} />,
    );
    const trigger = screen.getByRole("button", { name: "Case actions" });
    expect(trigger.getAttribute("title")).toBeNull();
    expect(trigger).toHaveAttribute("aria-label", "Case actions");
  });

  /** Pins the hint in the status bar after the dwell; fails when it never shows. */
  it("surfaces the hint in the status bar after the dwell when hovered", () => {
    jest.useFakeTimers();
    render(
      <HoverHintProvider>
        <Menu items={items} ariaLabel={"Case actions"} hint={"Do things"} />
        <ActiveHint />
      </HoverHintProvider>,
    );
    fireEvent.pointerEnter(
      screen.getByRole("button", { name: "Case actions" }),
    );
    act(() => jest.advanceTimersByTime(HOVER_HINT_DWELL_MS));
    expect(screen.getByTestId(ACTIVE_HINT_TESTID)).toHaveTextContent(
      "Do things",
    );
    act(() => jest.runOnlyPendingTimers());
    jest.useRealTimers();
  });

  /** Pins the menu opening on a click; fails when it stays shut. */
  it("still opens its menu when the trigger is clicked", () => {
    render(
      <Menu items={items} ariaLabel={"Case actions"} hint={"Do things"} />,
    );
    fireEvent.click(screen.getByRole("button", { name: "Case actions" }));
    expect(
      screen.getByRole("menuitem", { name: "Action A" }),
    ).toBeInTheDocument();
  });

  // Choosing an item must both act ONCE and close the menu. A menu left standing
  // after a selection covers the pane beneath it and invites a second press on an
  // action that has already run.
  it("closes on outside pointer-down after an item is chosen", async () => {
    const onSelect = jest.fn();
    render(
      <Menu
        items={[{ id: "a", label: "Action A", onSelect }]}
        ariaLabel={"Case actions"}
        hint={"Do things"}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: "Case actions" }));
    fireEvent.click(screen.getByRole("menuitem", { name: "Action A" }));
    expect(onSelect).toHaveBeenCalledTimes(1);
    // The surface unmounts once its exit motion (none in jsdom) has settled.
    await waitFor(() =>
      expect(screen.queryByRole("menuitem", { name: "Action A" })).toBeNull(),
    );
  });

  /** Pins a disabled trigger that opens nothing without items; fails when an empty menu opens. */
  it("disables the trigger and refuses to open when there are no items", () => {
    render(<Menu items={[]} ariaLabel={"Case actions"} hint={"Do things"} />);
    const trigger = screen.getByRole("button", { name: "Case actions" });
    expect(trigger).toHaveAttribute("aria-disabled", "true");
    expect(trigger).not.toHaveAttribute("aria-haspopup");
    fireEvent.click(trigger);
    expect(screen.queryByRole("menu")).toBeNull();
    expect(screen.queryByRole("menuitem")).toBeNull();
  });

  /** Pins the empty-state hint on hover; fails when no reason is given. */
  it("surfaces the empty-state hint on hover when the menu is empty", () => {
    jest.useFakeTimers();
    render(
      <HoverHintProvider>
        <Menu
          items={[]}
          ariaLabel={"Case actions"}
          hint={"Do things"}
          emptyHint={"Nothing here"}
        />
        <ActiveHint />
      </HoverHintProvider>,
    );
    fireEvent.pointerEnter(
      screen.getByRole("button", { name: "Case actions" }),
    );
    act(() => jest.advanceTimersByTime(HOVER_HINT_DWELL_MS));
    expect(screen.getByTestId(ACTIVE_HINT_TESTID)).toHaveTextContent(
      "Nothing here",
    );
    act(() => jest.runOnlyPendingTimers());
    jest.useRealTimers();
  });

  /** Pins that a disabled item is not selected; fails when its handler runs. */
  it("does not select a disabled item", () => {
    const onSelect = jest.fn();
    render(
      <Menu
        items={[{ id: "a", label: "Action A", onSelect, disabled: true }]}
        ariaLabel={"Case actions"}
        hint={"Do things"}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: "Case actions" }));
    const row = screen.getByRole("menuitem", { name: "Action A" });
    expect(row).toBeDisabled();
    fireEvent.click(row);
    expect(onSelect).not.toHaveBeenCalled();
  });

  /**
   * A dimmed row that explains itself has to stay hoverable, and a natively
   * disabled button emits no pointer events — so the explanation would never
   * arrive and the reader would be left guessing at a greyed action. A hinted
   * inert row therefore carries `aria-disabled` instead, and refuses the click
   * just the same.
   */
  it("keeps a hinted disabled row hoverable, and still refuses it", () => {
    const onSelect = jest.fn();
    render(
      <Menu
        items={[
          {
            id: "a",
            label: "Action A",
            onSelect,
            disabled: true,
            hint: "Not while the study is delivered.",
          },
        ]}
        ariaLabel={"Case actions"}
        hint={"Do things"}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: "Case actions" }));
    const row = screen.getByRole("menuitem", { name: "Action A" });
    expect(row).toHaveAttribute("aria-disabled", "true");
    expect(row).not.toBeDisabled();
    fireEvent.click(row);
    expect(onSelect).not.toHaveBeenCalled();
  });
});

/** The menu surface. */
describe("MenuSurface", () => {
  // Consumers that position or measure the panel themselves need the real node;
  // a surface that swallowed the ref would leave them measuring nothing.
  it("forwards its ref to the panel element", () => {
    const ref = { current: null as HTMLDivElement | null };
    render(<MenuSurface ref={ref} data-testid={"surface"} />);
    expect(ref.current).toBe(screen.getByTestId("surface"));
  });
});

/** The menu row's slots, tones and attributes. */
describe("MenuRow", () => {
  /** Pins the icon, label and trailing slots; fails when one is dropped. */
  it("renders the icon, label and trailing slots", () => {
    render(
      <MenuRow icon={<span>I</span>} trailing={<span>T</span>}>
        Label
      </MenuRow>,
    );
    const row = screen.getByRole("button", { name: /Label/ });
    expect(row).toHaveClass("row");
    expect(row).toHaveTextContent("I");
    expect(row).toHaveTextContent("Label");
    expect(row).toHaveTextContent("T");
    expect(row.getAttribute("title")).toBeNull();
  });

  /** Pins the active and danger modifiers; fails when a class is missing. */
  it("applies the active (selected) and danger tone modifiers", () => {
    const { rerender } = render(<MenuRow active={true}>Row</MenuRow>);
    expect(screen.getByRole("button")).toHaveClass("_active");
    rerender(<MenuRow tone={"danger"}>Row</MenuRow>);
    expect(screen.getByRole("button")).toHaveClass("_danger");
  });

  /** Pins button attributes passed through; fails when role, disabled or aria is lost. */
  it("passes button attributes through (role, type, disabled, aria)", () => {
    render(
      <MenuRow role={"menuitemradio"} aria-checked={true} disabled={true}>
        Row
      </MenuRow>,
    );
    const row = screen.getByRole("menuitemradio");
    expect(row).toBeDisabled();
    expect(row).toHaveAttribute("aria-checked", "true");
    expect(row).toHaveAttribute("type", "button");
  });

  // Rows default to `type="button"` so a row inside a form cannot submit it by
  // accident, but a consumer that genuinely wants a submit row must still be able
  // to say so — the default is a default, not a lock.
  it("honours an explicit submit type for a form-wrapped row", () => {
    render(<MenuRow type={"submit"}>Log out</MenuRow>);
    expect(screen.getByRole("button", { name: "Log out" })).toHaveAttribute(
      "type",
      "submit",
    );
  });
});

/**
 * The divider is a hairline between groups of rows in a live menu — the user menu
 * puts one between the role switcher and the settings/log-out group. Its whole job
 * is to be seen and not otherwise exist: a menu is navigated by keyboard, and a
 * separator that announced itself as an item would give the reader a stop that
 * selects nothing and reads as nothing to a screen reader.
 */
describe("MenuDivider", () => {
  /** Pins a separator without label or action; fails when it becomes a control. */
  it("renders a separator that carries no label and no action", () => {
    const { container } = render(<MenuDivider />);
    const separator = container.firstElementChild as HTMLElement;
    expect(separator.tagName).toBe("DIV");
    expect(separator).toHaveClass("divider");
    expect(separator).toHaveAttribute("role", "separator");
    expect(separator).toHaveAttribute("aria-hidden", "true");
    expect(separator).toBeEmptyDOMElement();
  });

  /** Pins separators skipped by keys and roles; fails when a reader lands on one. */
  it("is skipped by every way a reader reaches a menu's items", () => {
    render(
      <MenuSurface>
        <MenuRow role={"menuitem"}>Assume role</MenuRow>
        <MenuDivider />
        <MenuRow role={"menuitem"}>Settings</MenuRow>
      </MenuSurface>,
    );
    // Not an item, not a button, not a tab stop: the separator sits between the two
    // groups without ever becoming a place the reader can land.
    expect(
      screen.getAllByRole("menuitem").map((row) => row.textContent),
    ).toEqual(["Assume role", "Settings"]);
    expect(screen.queryAllByRole("button")).toHaveLength(0);
    expect(screen.getByRole("separator", { hidden: true })).not.toHaveAttribute(
      "tabindex",
    );
  });
});

/**
 * A choice row: its submenu lists the options beside the menu, the selected one checked, a
 * disabled one inert, and a pick reaches the choice's handler and closes the menu. Fails if a
 * folded select stops offering its options, checks the wrong one, or lets a disabled one through.
 */
describe("Menu choice rows", () => {
  const renderChoice = (onChange = jest.fn(), disabled = false) => {
    render(
      <Menu
        ariaLabel={"More"}
        hint={"More actions"}
        items={[
          {
            id: "kind",
            label: "Taxonomy",
            disabled,
            choice: {
              options: {
                clinical: {
                  label: "Clinical",
                  disabled: true,
                  hint: "Not here.",
                },
                pi: { label: "PI" },
                other: { label: "Other" },
              },
              value: "pi",
              onChange,
            },
          },
        ]}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: "More" }));
    return onChange;
  };

  /**
   * Pins the selected option after the row's label and its submenu; fails when either is missing.
   */
  it("shows the selected option's label after the row's own and opens a submenu", () => {
    renderChoice();
    const row = screen.getByRole("menuitem", { name: /Taxonomy/ });
    expect(row).toHaveTextContent("PI");
    expect(row).toHaveAttribute("aria-haspopup", "menu");
    fireEvent.click(row);
    expect(screen.getByRole("menuitemradio", { name: "PI" })).toHaveAttribute(
      "aria-checked",
      "true",
    );
    expect(
      screen.getByRole("menuitemradio", { name: "Other" }),
    ).toHaveAttribute("aria-checked", "false");
  });

  /** Pins a disabled option inert; fails when it emits a pick. */
  it("keeps a disabled option inert", () => {
    const onChange = renderChoice();
    fireEvent.click(screen.getByRole("menuitem", { name: /Taxonomy/ }));
    const clinical = screen.getByRole("menuitemradio", { name: "Clinical" });
    expect(clinical).toHaveAttribute("aria-disabled", "true");
    fireEvent.click(clinical);
    expect(onChange).not.toHaveBeenCalled();
  });

  /** Pins a pick emitted and the whole menu closed; fails when the menu stays open. */
  it("emits a pick and closes the whole menu", async () => {
    const onChange = renderChoice();
    fireEvent.click(screen.getByRole("menuitem", { name: /Taxonomy/ }));
    fireEvent.click(screen.getByRole("menuitemradio", { name: "Other" }));
    expect(onChange).toHaveBeenCalledWith("other");
    await waitFor(() =>
      expect(
        screen.queryByRole("menuitem", { name: /Taxonomy/ }),
      ).not.toBeInTheDocument(),
    );
  });

  /** Pins no submenu for a disabled row; fails when it opens. */
  it("never opens the submenu of a disabled row", () => {
    renderChoice(jest.fn(), true);
    fireEvent.click(screen.getByRole("menuitem", { name: /Taxonomy/ }));
    expect(screen.queryByRole("menuitemradio")).not.toBeInTheDocument();
  });

  /** A hairline item draws a separator between groups; fails when groups run together. */
  it("draws a divider item as a separator", () => {
    render(
      <Menu
        items={[
          { id: "a", label: "First", onSelect: () => undefined },
          { id: "line", divider: true },
          { id: "b", label: "Second", onSelect: () => undefined },
        ]}
        ariaLabel={"More"}
        hint={"More actions"}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: "More" }));
    expect(screen.getAllByRole("menuitem")).toHaveLength(2);
    expect(document.querySelector('[role="separator"]')).not.toBeNull();
  });

  /** A row that tracks its own run keeps the menu open; fails when it closes under it. */
  it("stays open after an action marked keepsOpen", () => {
    const onSelect = jest.fn();
    render(
      <Menu
        items={[{ id: "a", label: "Run", onSelect, keepsOpen: true }]}
        ariaLabel={"More"}
        hint={"More actions"}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: "More" }));
    fireEvent.click(screen.getByRole("menuitem", { name: "Run" }));
    expect(onSelect).toHaveBeenCalledTimes(1);
    expect(screen.getByRole("menuitem", { name: "Run" })).toBeInTheDocument();
  });
});
