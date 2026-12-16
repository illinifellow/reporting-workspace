/**
 * @file The folding bar: where pinned controls stand, and how a group leaves the row.
 *
 * Fails when a pinned control lands among the foldable ones (the free space no longer parts them),
 * when a group folds piecemeal, or when a folded group's controls are missing from the menu.
 */
import { fireEvent, render, screen } from "@testing-library/react";
import FoldingBar, { type BarControl } from "@/components/foldbar";

/** A plain control for the row. */
const control = (name: string) => <button type={"button"}>{name}</button>;

/** The labels of the row's buttons, in order. */
const rowButtons = (container: HTMLElement) =>
  [...container.querySelectorAll(":scope > div button")].map(
    ({ textContent }) => textContent,
  );

describe("FoldingBar", () => {
  /** Pinned controls trail the foldable ones whatever the listing order; fails when they mix. */
  it("draws pinned controls after the foldable ones", () => {
    const { container } = render(
      <FoldingBar
        menuLabel={"More"}
        menuHint={"More"}
        controls={[
          { id: "save", node: control("Save"), pinned: true },
          {
            id: "bold",
            node: control("Bold"),
            foldRank: 1,
            label: "Bold",
            onSelect: jest.fn(),
          },
        ]}
      />,
    );
    expect(rowButtons(container)).toEqual(["Bold", "Save"]);
  });

  /** A row pinning at its start leads with them; fails when they trail. */
  it("draws pinned controls first when they stand at the start", () => {
    const { container } = render(
      <FoldingBar
        menuLabel={"More"}
        menuHint={"More"}
        pinnedSide={"start"}
        controls={[
          {
            id: "bold",
            node: control("Bold"),
            foldRank: 1,
            label: "Bold",
            onSelect: jest.fn(),
          },
          { id: "search", node: control("Search"), pinned: true },
        ]}
      />,
    );
    expect(rowButtons(container)).toEqual(["Search", "Bold"]);
  });

  /** A row too narrow for its group moves the whole group to the menu; fails on a partial fold. */
  it("folds a group as one and lists its entries in the menu", () => {
    // jsdom lays nothing out: every control reports a box wider than the row, so the row keeps folding.
    jest
      .spyOn(HTMLElement.prototype, "getBoundingClientRect")
      .mockImplementation(function (this: HTMLElement) {
        const wide = this.tagName === "BUTTON";
        return {
          left: 0,
          right: wide ? 500 : 100,
          top: 0,
          bottom: 10,
          width: wide ? 500 : 100,
          height: 10,
          x: 0,
          y: 0,
          toJSON: () => ({}),
        };
      });
    const onUndo = jest.fn();
    const controls: BarControl[] = [
      {
        id: "history",
        node: (
          <>
            {control("Undo")}
            {control("Redo")}
          </>
        ),
        foldRank: 1,
        menuEntries: [
          { id: "undo", label: "Undo", onSelect: onUndo },
          { id: "redo", label: "Redo", onSelect: jest.fn() },
        ],
      },
    ];
    render(
      <FoldingBar menuLabel={"More"} menuHint={"More"} controls={controls} />,
    );
    expect(screen.queryByText("Undo", { selector: "button" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "More" }));
    expect(
      screen.getAllByRole("menuitem").map(({ textContent }) => textContent),
    ).toEqual(["Undo", "Redo"]);
    fireEvent.click(screen.getByRole("menuitem", { name: "Undo" }));
    expect(onUndo).toHaveBeenCalledTimes(1);
    jest.restoreAllMocks();
  });
});
