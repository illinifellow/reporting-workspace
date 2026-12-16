/**
 * RankList: rows draw the consumer's content and the add slot comes next; moves, removal, edits
 * and additions return the whole list; the ends cannot move outward; a drag by the handle moves a
 * row; the add slot disables when nothing can be made. Breaks when an edit is lost or a row lands
 * in the wrong place.
 */
import { fireEvent, render, screen } from "@testing-library/react";
import RankList from "@/components/ranklist";

const LABELS = {
  drag: "Drag",
  moveUp: "Up",
  moveDown: "Down",
  remove: "Remove",
  add: "Add",
};

const renderList = (
  entries = ["a", "b"],
  makeEntry: () => string | null = () => "c",
) => {
  const onUpdate = jest.fn();
  render(
    <RankList
      entries={entries}
      onUpdate={onUpdate}
      makeEntry={makeEntry}
      labels={LABELS}
      renderEntry={(entry, position, replace) => (
        <button
          onClick={() => replace(`${entry}!`)}
        >{`entry ${position} ${entry}`}</button>
      )}
    />,
  );
  return onUpdate;
};

describe("RankList", () => {
  it("draws each row's content and the add slot after them", () => {
    renderList();
    expect(screen.getByText("entry 0 a")).toBeTruthy();
    expect(screen.getAllByRole("listitem")).toHaveLength(3);
  });

  it("moves an entry and reports the whole list", () => {
    const onUpdate = renderList();
    fireEvent.click(screen.getAllByRole("button", { name: "Down" })[0]);
    expect(onUpdate).toHaveBeenCalledWith(["b", "a"]);
  });

  it("keeps the first row from moving up and the last from moving down", () => {
    renderList();
    expect(screen.getAllByRole("button", { name: "Up" })[0]).toBeDisabled();
    expect(screen.getAllByRole("button", { name: "Down" })[1]).toBeDisabled();
  });

  it("removes, replaces and appends entries", () => {
    const onUpdate = renderList();
    fireEvent.click(screen.getAllByRole("button", { name: "Remove" })[1]);
    expect(onUpdate).toHaveBeenLastCalledWith(["a"]);
    fireEvent.click(screen.getByText("entry 0 a"));
    expect(onUpdate).toHaveBeenLastCalledWith(["a!", "b"]);
    fireEvent.click(screen.getByRole("button", { name: "Add" }));
    expect(onUpdate).toHaveBeenLastCalledWith(["a", "b", "c"]);
  });

  it("moves an entry dragged by its handle onto another row", () => {
    const onUpdate = renderList(["a", "b", "c"]);
    const rows = screen.getAllByRole("listitem");
    fireEvent.dragStart(screen.getAllByRole("button", { name: "Drag" })[0], {
      dataTransfer: { setDragImage: jest.fn(), effectAllowed: "" },
    });
    fireEvent.dragOver(rows[2], { dataTransfer: {} });
    fireEvent.drop(rows[2], { dataTransfer: {} });
    expect(onUpdate).toHaveBeenCalledWith(["b", "c", "a"]);
  });

  it("disables the add slot when nothing can be made", () => {
    renderList(["a"], () => null);
    expect(screen.getByRole("button", { name: "Add" })).toBeDisabled();
  });
});
