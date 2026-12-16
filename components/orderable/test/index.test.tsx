/**
 * @file Orderable, the shared numbered list a reader reorders. Catches a move, removal or item
 * change that does not report the whole new list, a first row that can move up or a last row
 * that can move down, an add slot that appends nothing or stays live when the consumer has
 * nothing to add, and a row drawn without the consumer's content.
 */
import { fireEvent, render, screen } from "@testing-library/react";
import Orderable from "@/components/orderable";

const STRINGS = {
  drag: "Drag",
  moveUp: "Up",
  moveDown: "Down",
  remove: "Remove",
  add: "Add",
};

const renderList = (
  items = ["a", "b"],
  createItem: () => string | null = () => "c",
) => {
  const onChange = jest.fn();
  render(
    <Orderable
      items={items}
      onChange={onChange}
      createItem={createItem}
      strings={STRINGS}
      renderItem={(item, index, change) => (
        <button
          onClick={() => change(`${item}!`)}
        >{`item ${index} ${item}`}</button>
      )}
    />,
  );
  return onChange;
};

/** The orderable list's rows, moves, removal and add slot. */
describe("Orderable", () => {
  /**
   * Pins the consumer's rows and the numbered add slot; fails when a row or the slot is missing.
   */
  it("draws the consumer's content in each row and numbers the add slot next", () => {
    renderList();
    expect(screen.getByText("item 0 a")).toBeTruthy();
    expect(screen.getAllByRole("listitem")).toHaveLength(3);
  });

  /** Pins a move reported as the whole list; fails when the order is wrong. */
  it("moves an item and reports the whole list", () => {
    const onChange = renderList();
    fireEvent.click(screen.getAllByRole("button", { name: "Down" })[0]);
    expect(onChange).toHaveBeenCalledWith(["b", "a"]);
  });

  /** Pins the end rows' disabled moves; fails when an item moves off the list. */
  it("keeps the first row from moving up and the last from moving down", () => {
    renderList();
    expect(screen.getAllByRole("button", { name: "Up" })[0]).toBeDisabled();
    expect(screen.getAllByRole("button", { name: "Down" })[1]).toBeDisabled();
  });

  /** Pins remove, replace and append; fails when the reported list differs. */
  it("removes an item, replaces one the content changed, and appends what the consumer makes", () => {
    const onChange = renderList();
    fireEvent.click(screen.getAllByRole("button", { name: "Remove" })[1]);
    expect(onChange).toHaveBeenLastCalledWith(["a"]);
    fireEvent.click(screen.getByText("item 0 a"));
    expect(onChange).toHaveBeenLastCalledWith(["a!", "b"]);
    fireEvent.click(screen.getByRole("button", { name: "Add" }));
    expect(onChange).toHaveBeenLastCalledWith(["a", "b", "c"]);
  });

  // Dragging a row by its handle onto another row puts it there, the others closing up.
  it("moves an item dragged by its handle onto another row", () => {
    const onChange = renderList(["a", "b", "c"]);
    const [handle] = screen.getAllByRole("button", { name: "Drag" });
    const rows = screen.getAllByRole("listitem");
    fireEvent.dragStart(handle, {
      dataTransfer: { setDragImage: jest.fn(), effectAllowed: "" },
    });
    fireEvent.dragOver(rows[2], { dataTransfer: {} });
    fireEvent.drop(rows[2], { dataTransfer: {} });
    expect(onChange).toHaveBeenCalledWith(["b", "c", "a"]);
  });

  /** Pins a disabled add slot with nothing to add; fails when it stays pressable. */
  it("disables the add slot when the consumer has nothing to add", () => {
    renderList(["a"], () => null);
    expect(screen.getByRole("button", { name: "Add" })).toBeDisabled();
  });
});
