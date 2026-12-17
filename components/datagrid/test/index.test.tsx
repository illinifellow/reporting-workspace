/**
 * DataGrid: headers and cells in column order, hidden columns left out, the empty block, header
 * controls and hints from the column, inert rows marking the current one, and the drawer slot
 * (one per row, reporting the pointer, telling body from pinned). Breaks when the grid adds its
 * own controls, loses a cell or a hint, or wraps rows that reveal nothing.
 */
import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { HoverHintProvider, HOVER_HINT_DWELL_MS } from "@/components/hoverHint";
import { ActiveHint, ACTIVE_HINT_TESTID } from "@/test/activeHint";
import { DataGrid, type DataGridColumn } from "@/components/datagrid";

interface Row {
  id: string;
  name: string;
  score: number;
}

const ROWS: Row[] = [
  { id: "a", name: "Alpha", score: 1 },
  { id: "b", name: "Beta", score: 2 },
];

const COLUMNS: DataGridColumn<Row>[] = [
  { id: "name", heading: "Name", cell: (row) => row.name },
  {
    id: "score",
    heading: () => "Score",
    cell: (row) => row.score,
    align: "end",
  },
  { id: "secret", heading: "Hidden", cell: () => "nope", hidden: true },
];

const grid = (props: Partial<Parameters<typeof DataGrid<Row>>[0]> = {}) =>
  render(
    <DataGrid<Row>
      rows={ROWS}
      columns={COLUMNS}
      rowId={(row) => row.id}
      empty={"No data"}
      testId={"g"}
      {...props}
    />,
  );

describe("DataGrid", () => {
  it("draws headers and the cells of every row", () => {
    grid();
    ["Name", "Score", "Alpha", "Beta"].forEach((text) =>
      expect(screen.getByText(text)).toBeInTheDocument(),
    );
  });

  it("leaves hidden columns out", () => {
    grid();
    expect(screen.queryByText("Hidden")).not.toBeInTheDocument();
    expect(screen.queryByText("nope")).not.toBeInTheDocument();
  });

  it("shows the empty block without rows", () => {
    grid({ rows: [] });
    expect(screen.getByText("No data")).toBeInTheDocument();
  });

  it("adds no control of its own and keeps the row order when a header button is pressed", () => {
    const onSort = jest.fn();
    expect(within(grid().getByTestId("g")).queryByRole("button")).toBeNull();
    grid({
      testId: "s",
      columns: [
        {
          id: "name",
          heading: () => (
            <button type={"button"} onClick={onSort}>
              {"Sort"}
            </button>
          ),
          cell: (row) => row.name,
        },
      ],
    });
    fireEvent.click(screen.getByRole("button", { name: "Sort" }));
    expect(onSort).toHaveBeenCalledTimes(1);
    expect(
      screen.getAllByTestId("s-cell-name").map((cell) => cell.textContent),
    ).toEqual(["Alpha", "Beta"]);
  });

  it("shows a column's heading hint on hover-dwell", () => {
    jest.useFakeTimers();
    render(
      <HoverHintProvider>
        <DataGrid<Row>
          rows={ROWS}
          columns={[
            {
              id: "score",
              heading: "Diff.",
              headingHint: "Case difficulty score",
              cell: (row) => row.score,
            },
          ]}
          rowId={(row) => row.id}
          empty={null}
        />
        <ActiveHint />
      </HoverHintProvider>,
    );
    fireEvent.pointerEnter(screen.getByText("Diff.").closest("div")!);
    act(() => jest.advanceTimersByTime(HOVER_HINT_DWELL_MS));
    expect(screen.getByTestId(ACTIVE_HINT_TESTID)).toHaveTextContent(
      "Case difficulty score",
    );
    act(() => jest.runOnlyPendingTimers());
    jest.useRealTimers();
  });

  it("keeps rows inert and marks the current one", () => {
    const { container } = grid({ isCurrent: (row) => row.id === "b" });
    expect(container.querySelectorAll("[aria-current='true']")).toHaveLength(1);
    expect(screen.queryByRole("button")).not.toBeInTheDocument();
    expect(container.querySelectorAll("[tabindex]")).toHaveLength(0);
  });

  it("draws a drawer only under the row it names", () => {
    grid({
      drawer: (row) =>
        row.id === "b" ? <p>{`Detail of ${row.name}`}</p> : null,
    });
    expect(screen.getByText("Detail of Beta")).toBeInTheDocument();
    expect(screen.queryByText("Detail of Alpha")).not.toBeInTheDocument();
  });

  it("reports the pointer for a row and its drawer together", () => {
    const onRowEnter = jest.fn();
    const onRowLeave = jest.fn();
    grid({
      drawer: (row) => <p>{`Detail of ${row.name}`}</p>,
      onRowEnter,
      onRowLeave,
    });
    const slot = screen
      .getByText("Detail of Alpha")
      .closest("[data-row-slot]")!;
    expect(slot).toContainElement(screen.getByText("Alpha"));
    fireEvent.mouseEnter(slot);
    expect(onRowEnter).toHaveBeenCalledWith(ROWS[0]);
    fireEvent.mouseLeave(slot);
    expect(onRowLeave).toHaveBeenCalledWith(ROWS[0]);
  });

  it("tells the pinned slot from the body's", () => {
    const { container } = grid({
      pinned: { id: "p", name: "Pinned", score: 9 },
      drawer: (row) => <p>{`Detail of ${row.name}`}</p>,
    });
    expect(container.querySelectorAll('[data-row-slot="body"]')).toHaveLength(
      ROWS.length,
    );
    expect(container.querySelectorAll('[data-row-slot="pinned"]')).toHaveLength(
      1,
    );
  });

  it("wraps no row in a slot when nothing is revealed", () => {
    const { container } = grid();
    expect(container.querySelectorAll("[data-row-slot]")).toHaveLength(0);
  });
});
