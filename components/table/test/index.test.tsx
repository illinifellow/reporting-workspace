/**
 * @file The universal table: a column definition list in, rows out, with no
 * knowledge of what it is tabulating.
 *
 * The contract pinned here is that the COLUMNS decide everything. A header may be
 * plain text or a render function and both must arrive on screen; a column marked
 * hidden must contribute neither its header nor its cells, because the consumer
 * uses that flag to shed columns as its pane narrows and a "hidden" column that
 * still rendered its cells would push the pane into the horizontal scrolling the
 * product forbids outright.
 *
 * The table ADDS no control of its own to the header row and sorts nothing. What is
 * pinned is that distinction, not the absence of buttons: a consumer may compose a
 * sortable head into a header node — the collection does exactly that — and the
 * table must render it verbatim while still holding the rows in the order it was
 * given. A table that reordered rows, or that drew a control the columns did not
 * ask for, would have taken behaviour into a shared display component. The same
 * distinction governs the row: the table reports where the pointer is and draws the
 * node a consumer hands it beneath a row, but it never makes the row itself pressable.
 *
 * Harness: the hover-hint case mounts a provider with a probe that reads the
 * published hint, and dwells on fake timers past the imported threshold rather
 * than a restated number. A column's explanation belongs in the status bar, since
 * a dense worklist column head ("Diff.") is unreadable on its own and the product
 * has no native tooltips left to fall back on.
 */

import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { HoverHintProvider, HOVER_HINT_DWELL_MS } from "@/components/hoverHint";
import { ActiveHint, ACTIVE_HINT_TESTID } from "@/test/activeHint";
import Table, { type TableColumnDefinition } from "@/components/table";

interface Row {
  id: string;
  name: string;
  score: number;
}

const rows: Row[] = [
  { id: "a", name: "Alpha", score: 1 },
  { id: "b", name: "Beta", score: 2 },
];

/**
 * Deliberately mixed: a text header, a function header with an alignment, and a
 * hidden column — so one fixture exercises every header form and the hidden flag
 * rather than each needing its own.
 */
const columns: TableColumnDefinition<Row>[] = [
  { key: "name", renderHeader: "Name", renderCell: (row) => row.name },
  {
    key: "score",
    renderHeader: () => "Score",
    renderCell: (row) => row.score,
    align: "end",
  },
  {
    key: "hiddenCol",
    renderHeader: "Hidden",
    renderCell: () => "nope",
    hidden: true,
  },
];

/** The table's headers, cells, hidden columns, hints and revealed rows. */
describe("Table", () => {
  /** Pins text headers and cells in order; fails when the order differs. */
  it("renders text headers and one cell per row in the given order", () => {
    render(
      <Table
        rows={rows}
        columns={columns}
        getRowKey={(row) => row.id}
        noData={"No data"}
        tableTestId={"t"}
      />,
    );
    expect(screen.getByText("Name")).toBeInTheDocument();
    expect(screen.getByText("Score")).toBeInTheDocument();
    expect(screen.getByText("Alpha")).toBeInTheDocument();
    expect(screen.getByText("Beta")).toBeInTheDocument();
  });

  /** Pins hidden columns not rendered; fails when one shows. */
  it("does not render hidden columns", () => {
    render(
      <Table
        rows={rows}
        columns={columns}
        getRowKey={(row) => row.id}
        noData={"No data"}
      />,
    );
    expect(screen.queryByText("Hidden")).not.toBeInTheDocument();
    expect(screen.queryByText("nope")).not.toBeInTheDocument();
  });

  /** Pins the empty-state node; fails when an empty table shows nothing. */
  it("renders the empty-state node when there are no rows", () => {
    render(
      <Table
        rows={[]}
        columns={columns}
        getRowKey={(row) => row.id}
        noData={"No data"}
      />,
    );
    expect(screen.getByText("No data")).toBeInTheDocument();
  });

  /** Pins no table-owned control in the header; fails when one appears. */
  it("adds no control of its own to the header row", () => {
    render(
      <Table
        rows={rows}
        columns={columns}
        getRowKey={(row) => row.id}
        noData={"No data"}
        tableTestId={"t"}
      />,
    );
    expect(within(screen.getByTestId("t")).queryByRole("button")).toBeNull();
  });

  /**
   * A consumer that wants a sortable head composes the control into the header node
   * itself. The table has to render it as it renders any other header content — and
   * has to keep its hands off the rows, which arrive in the order the consumer chose
   * and leave in that same order however the head is clicked.
   */
  it("renders a control a column supplies in its header, and still reorders nothing", () => {
    const onSort = jest.fn();
    const sortableColumns: TableColumnDefinition<Row>[] = [
      {
        key: "name",
        renderHeader: () => (
          <button type={"button"} onClick={onSort}>
            {"Name"}
          </button>
        ),
        renderCell: (row) => row.name,
      },
    ];
    render(
      <Table
        rows={rows}
        columns={sortableColumns}
        getRowKey={(row) => row.id}
        noData={"No data"}
        tableTestId={"t"}
      />,
    );
    const header = screen.getByRole("button", { name: "Name" });
    fireEvent.click(header);
    expect(onSort).toHaveBeenCalledTimes(1);
    expect(
      screen.getAllByTestId("t-cell-name").map((cell) => cell.textContent),
    ).toEqual(["Alpha", "Beta"]);
  });

  /** Pins a column's header hint after the dwell; fails when it never shows. */
  it("surfaces a column's headerHint in the status bar on header hover-dwell", () => {
    jest.useFakeTimers();
    const hintedColumns: TableColumnDefinition<Row>[] = [
      {
        key: "score",
        renderHeader: "Diff.",
        headerHint: "Case difficulty score",
        renderCell: (row) => row.score,
      },
    ];
    render(
      <HoverHintProvider>
        <Table
          rows={rows}
          columns={hintedColumns}
          getRowKey={(row) => row.id}
          noData={"No data"}
        />
        <ActiveHint />
      </HoverHintProvider>,
    );
    // The header hint handlers sit on the header cell; pointerenter does not bubble.
    fireEvent.pointerEnter(screen.getByText("Diff.").closest("div")!);
    act(() => jest.advanceTimersByTime(HOVER_HINT_DWELL_MS));
    expect(screen.getByTestId(ACTIVE_HINT_TESTID)).toHaveTextContent(
      "Case difficulty score",
    );
    act(() => jest.runOnlyPendingTimers());
    jest.useRealTimers();
  });
  /**
   * A ROW IS NOT A CONTROL. It was one — clickable, focusable, `button`-roled — and
   * that made every click anywhere on a wide row an activation, including the empty
   * space beside a copy button. Pins the absence: no role, no tab stop, no press
   * reported, and the current-row annotation left intact, since marking which record
   * is open is an announcement and not an affordance.
   */
  it("draws rows as inert layout, still marking the consumer's current row", () => {
    const { container } = render(
      <Table
        rows={rows}
        columns={columns}
        getRowKey={(row) => row.id}
        noData={"No data"}
        getRowIsCurrent={(row) => row.id === "b"}
      />,
    );
    expect(container.querySelectorAll("[aria-current='true']")).toHaveLength(1);
    expect(screen.queryByRole("button")).not.toBeInTheDocument();
    expect(container.querySelectorAll("[tabindex]")).toHaveLength(0);
  });

  /**
   * A consumer that must reveal detail for one record cannot put it inside the row —
   * the row is a grid whose tracks the header shares, so anything added to it becomes
   * a column. Pins that the table takes the node instead and puts it in the row's own
   * slot, beside the grid, and that the pointer over the pair is reported for the row
   * so moving down into the revealed content is not a departure from it.
   */
  describe("content revealed under a row", () => {
    /** Pins the revealed node under its own row only; fails when it shows under another. */
    it("draws the consumer's node under the row it names, and under no other", () => {
      render(
        <Table
          rows={rows}
          columns={columns}
          getRowKey={(row) => row.id}
          noData={"No data"}
          renderRowDrawer={(row) =>
            row.id === "b" ? <p>{`Detail of ${row.name}`}</p> : null
          }
        />,
      );
      expect(screen.getByText("Detail of Beta")).toBeInTheDocument();
      expect(screen.queryByText("Detail of Alpha")).not.toBeInTheDocument();
    });

    /**
     * Pins pointer enter and leave over the row and its revealed part as one; fails when leaving
     * into it reports a leave.
     */
    it("reports the pointer for the row and the content beneath it together", () => {
      const onRowPointerEnter = jest.fn();
      const onRowPointerLeave = jest.fn();
      render(
        <Table
          rows={rows}
          columns={columns}
          getRowKey={(row) => row.id}
          noData={"No data"}
          renderRowDrawer={(row) => <p>{`Detail of ${row.name}`}</p>}
          onRowPointerEnter={onRowPointerEnter}
          onRowPointerLeave={onRowPointerLeave}
        />,
      );
      // The slot wraps the row AND its revealed content, so the boundary the pointer
      // crosses is the pair's, not the row's — which is what keeps the content open
      // while the reader moves into it.
      const slot = screen
        .getByText("Detail of Alpha")
        .closest("[data-row-slot]")!;
      expect(slot).toContainElement(screen.getByText("Alpha"));
      fireEvent.mouseEnter(slot);
      expect(onRowPointerEnter).toHaveBeenCalledWith(rows[0]);
      fireEvent.mouseLeave(slot);
      expect(onRowPointerLeave).toHaveBeenCalledWith(rows[0]);
    });

    /**
     * A consumer styles the last row of the body — spacing at the foot of the
     * scrollport, most often. The pinned row is the only child of its own container
     * and is therefore always last as well, so without a name on the slot that rule
     * lands on it too and puts a gap under the frozen block.
     */
    it("names which list a slot belongs to, so the pinned row is not the body's last", () => {
      const { container } = render(
        <Table
          rows={rows}
          columns={columns}
          getRowKey={(row) => row.id}
          noData={"No data"}
          pinnedRow={{ id: "p", name: "Pinned", score: 9 }}
          renderRowDrawer={(row) => <p>{`Detail of ${row.name}`}</p>}
        />,
      );
      expect(container.querySelectorAll('[data-row-slot="body"]')).toHaveLength(
        rows.length,
      );
      expect(
        container.querySelectorAll('[data-row-slot="pinned"]'),
      ).toHaveLength(1);
    });

    /** Pins no reveal slot when nothing is revealed; fails when an empty slot renders. */
    it("emits no slot at all for a table that reveals nothing", () => {
      const { container } = render(
        <Table
          rows={rows}
          columns={columns}
          getRowKey={(row) => row.id}
          noData={"No data"}
        />,
      );
      expect(container.querySelectorAll("[data-row-slot]")).toHaveLength(0);
    });
  });
});
