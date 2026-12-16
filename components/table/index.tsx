"use client";
/**
 * @file Reusable, data-agnostic grid table.
 *
 * Part of the shared component library. Renders a collection of rows against a
 * declarative list of columns, knowing nothing about the row model — every cell and
 * header is produced by caller-provided render functions. Pure display: it does not
 * filter, search or sort; ordering and filtering belong to the caller, and so does
 * any control the head row carries — the table renders the header node it is given
 * and adds nothing of its own, optionally with a status-bar hover hint per column.
 *
 * Layout is not CSS-driven: the container's width is measured with a
 * `ResizeObserver` and turned into explicit pixel grid tracks, so the header row,
 * the optional pinned row and every body row share one `grid-template-columns` and
 * stay aligned without the caller measuring anything.
 *
 * A ROW IS NOT A CONTROL. The table reports where the pointer is and will render a
 * node beneath a row on the caller's say-so, but it never makes a row clickable,
 * focusable or `button`-roled: a row is a band of cells, and what is pressable inside
 * it is whatever the caller's own cells put there.
 *
 * Key dependencies: `classnames`, the workstation hover-hint system, and the table
 * CSS module.
 */
import classnames from "classnames";
import {
  Fragment,
  memo,
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type ReactNode,
} from "react";
import { useHoverHint } from "@/components/hoverHint";
import styles from "@/components/table/index.module.scss";

/**
 * Horizontal alignment options for header/cell content wrappers. `"start"` is the
 * implicit default and adds no class.
 */
type TableColumnAlignment = "start" | "end" | "center";

/**
 * One declarative column definition consumed by the table renderer.
 *
 * A column is either FIXED (`widthPx` given) — an exact track that never grows nor
 * shrinks — or FLEXIBLE (no `widthPx`) — a track that holds a floor and grows with
 * the container. See {@link resolveColumnWidths} for the distribution rules.
 *
 * @template TRow - Row model type.
 * @template TColumnKey - String-like column key union.
 */
export interface TableColumnDefinition<
  TRow,
  TColumnKey extends string = string,
> {
  /**
   * Stable unique column key. Required. Used as the header's React key, as the
   * `data-column-key` attribute on every cell, and as the suffix of the per-cell
   * test id. Duplicated keys produce duplicate React keys and colliding test ids.
   */
  key: TColumnKey;
  /**
   * Header content: either a node rendered as-is, or a zero-argument factory called
   * on every render. Required.
   *
   * Rendered verbatim, whatever it is. The table adds NO control of its own to the
   * head row and performs no sorting, filtering or reordering — a consumer that
   * wants a sortable head composes the control into this node and keeps the
   * behaviour on its own side, which is what {@link Collection} does. The
   * distinction the table holds is between rendering a control and OWNING one; only
   * the second would put behaviour into a shared display component.
   */
  renderHeader: (() => ReactNode) | ReactNode;
  /**
   * Optional explanation surfaced in the status bar on hover-dwell over the column
   * header — for headers whose short label a user might not grasp (e.g. an
   * abbreviation). Supplied by the consumer so the table stays impersonal. When
   * absent or empty the hover-hint hook is inert and the header is a plain cell.
   */
  headerHint?: string;
  /**
   * Cell content renderer, called once per row with that row's data. Required.
   * Returning `null`/`undefined` renders an empty cell; the cell box is still
   * emitted so the grid stays aligned.
   */
  renderCell: (rowData: TRow) => ReactNode;
  /**
   * Fixed width in pixels. Present (including `0`) makes the column fixed: it is
   * excluded from phase-one growth and keeps this exact width. Negative values are
   * clamped to `0`. Absent or `null` makes the column flexible.
   */
  widthPx?: number;
  /**
   * Minimum width in pixels for a flexible column — the floor it never shrinks
   * below and the base it grows from. Negative values are clamped to `0`. Defaults
   * to {@link TABLE_DEFAULT_COLUMN_MIN_WIDTH_PX} when absent. Ignored on a fixed
   * column.
   */
  minWidthPx?: number;
  /**
   * Maximum width in pixels for a flexible column. The column grows toward this cap
   * first; once every flexible column reaches its cap, any remaining space is
   * shared equally by all non-rigid columns. Omit for an uncapped flexible column,
   * which absorbs growth without limit in phase one. Ignored on a fixed column.
   */
  maxWidthPx?: number;
  /**
   * Excludes the column from the phase-two equal distribution: it keeps its exact
   * width even on very wide screens. Use for indicator/icon columns whose width is
   * meaningless to widen. Defaults to `false`. Does not affect phase one, so a
   * rigid flexible column still grows toward its own cap.
   */
  rigid?: boolean;
  /**
   * Shared horizontal alignment for this column's header and cells. Defaults to
   * `"start"` (no alignment class emitted).
   */
  align?: TableColumnAlignment;
  /**
   * Hides the column entirely: it is dropped before widths are resolved, so it
   * occupies no track and contributes nothing to the minimum width. Defaults to
   * `false`.
   */
  hidden?: boolean;
}

/**
 * Props for the table.
 *
 * @template TRow - Row model type.
 * @template TColumnKey - Column key union type.
 */
interface TableProps<TRow, TColumnKey extends string = string> {
  /**
   * Body rows, already filtered and ordered by the caller. Required. An empty array
   * renders the `noData` node instead of rows; the header (and any pinned row)
   * still render.
   */
  rows: TRow[];
  /**
   * Declarative column definitions in display order. Required. Entries with
   * `hidden: true` are filtered out first. An empty (or entirely hidden) list
   * yields a table with no tracks.
   */
  columns: TableColumnDefinition<TRow, TColumnKey>[];
  /**
   * Stable key resolver for React list rendering, also used as the prefix of each
   * cell's test id. Required. Must return a value unique across `rows` and the
   * pinned row.
   */
  getRowKey: (rowData: TRow) => string;
  /**
   * Empty-state node rendered in place of the rows when `rows` is empty. Required
   * as a prop, but a falsy node (`null`, `""`, `false`) is honoured and renders
   * nothing at all — the body is then simply empty.
   */
  noData: ReactNode;
  /**
   * Optional additional class merged onto the outer scroll container for call-site
   * sizing. Absent means the module's own container class only.
   */
  className?: string;
  /**
   * Optional class resolver for row-level state styles (selected, muted, …),
   * applied to body rows and to the pinned row alike. Returning `undefined` adds no
   * class. Defaults to a resolver returning `""`.
   */
  getRowClassName?: (rowData: TRow) => string | undefined;
  /**
   * Optional class merged onto the empty-state wrapper. Absent means the module's
   * own empty-state class only. Irrelevant when `rows` is non-empty.
   */
  noDataClassName?: string;
  /**
   * Optional test id applied to the table root. When given it also derives
   * `<tableTestId>-cell-<columnKey>` on every cell and `<tableTestId>-pinned` on the
   * pinned-row wrapper. When absent no test ids are emitted anywhere.
   */
  tableTestId?: string;
  /**
   * A row lifted out of the scrolling body and held against the top of the
   * scrollport, immediately beneath the header and above every row in `rows`.
   *
   * It exists for the row a consumer must keep on screen whatever the body
   * currently contains — one the body may legitimately have excluded. Because it
   * shares the header's sticky block it also shares the header's column widths,
   * so it stays aligned with the body without the consumer measuring anything.
   *
   * Rendered exactly like a body row: same cell markup, same `getRowClassName`,
   * same per-cell test ids. It is separated from the body by a horizontal rule so
   * the boundary of the scrolling region is visible once rows pass beneath it.
   *
   * The row must NOT also appear in `rows`; the table does not deduplicate, and a
   * row given in both places renders twice with a duplicated key-derived test id.
   * Deciding whether the body already covers it belongs to the consumer, which is
   * the only party that knows what the body was filtered by.
   *
   * `undefined` or `null` — the default — pins nothing and emits no sticky row and
   * no rule, leaving the table exactly as it renders without the feature. A row
   * absent from the underlying data set is not detectable here and is rendered as
   * given; passing a stale row is a consumer bug, not a state the table repairs.
   */
  pinnedRow?: TRow | null;
  /**
   * Marks one row as the reader's current selection, so it is announced as such
   * (`aria-current`). Purely an accessibility annotation: the visual treatment of a
   * current row arrives through `getRowClassName` like every other row state.
   * Defaults to a resolver marking nothing.
   *
   * @param rowData - The row being tested.
   * @returns `true` when this row is the current one.
   */
  getRowIsCurrent?: (rowData: TRow) => boolean;
  /**
   * Content rendered BENEATH one row, inside that row's own slot and outside the
   * row's grid — so it spans the whole table width without becoming a track and
   * cannot disturb the columns the header and every other row share.
   *
   * Supplying it wraps every row in a slot element (`data-row-slot`, valued `"body"`
   * or `"pinned"`), which the consumer's stylesheet can address to give the last row
   * in the list its own spacing; without it the rows are emitted bare, exactly as
   * before.
   *
   * The table decides nothing about WHEN the node appears: it calls this for every
   * row on every render, and the consumer returns `null` for the rows that should
   * show nothing. The returned node is in the flow and DISPLACES the rows below it
   * rather than covering them.
   *
   * @param rowData - The row whose slot is being filled.
   * @returns The node to draw under that row, or `null`/`undefined` for none.
   */
  renderRowDrawer?: (rowData: TRow) => ReactNode;
  /**
   * Optional content drawn in the row's SLOT rather than in the row, so it can sit
   * OUTSIDE the row's own box — a mark in the gutter beside it, say. A row applies
   * paint containment (it is rendered lazily while off screen), which clips anything
   * its own cells try to draw past its edges; this is the one place a consumer can
   * reach that gutter. Positioning is the consumer's, against the slot.
   *
   * Rendered only when `renderRowDrawer` is also supplied, because the slot exists only
   * then. Returning `null` draws nothing.
   */
  renderRowLead?: (rowData: TRow) => ReactNode;
  /**
   * Called when the pointer enters a row's slot — the row together with whatever
   * `renderRowDrawer` put beneath it, so moving from the row into that content is
   * not a departure.
   *
   * Reporting the pointer is all the table does with it; a row is still not a
   * control and gains no role, no tab stop and no click handling.
   *
   * @param rowData - The row the pointer entered.
   */
  onRowPointerEnter?: (rowData: TRow) => void;
  /**
   * Called when the pointer leaves a row's slot entirely.
   *
   * @param rowData - The row the pointer left.
   */
  onRowPointerLeave?: (rowData: TRow) => void;
}

/**
 * Layout metadata resolved from the visible columns and the measured container.
 */
interface TableLayout {
  /** CSS `grid-template-columns` string of explicit px tracks, one per visible column. */
  gridTemplateColumns: string;
  /** Resolved total table width in pixels: the container width, or the table's own minimum when the container is narrower (or not yet measured). */
  tableWidthPx: number;
  /** Aggregate minimum width in pixels, below which the container scrolls horizontally. */
  minWidthPx: number;
}

/**
 * Fallback minimum width in pixels applied to a flexible column that declares no
 * `minWidthPx`, so an unconstrained column can never collapse to nothing.
 */
const TABLE_DEFAULT_COLUMN_MIN_WIDTH_PX = 64;

/**
 * Filters out columns marked `hidden`.
 *
 * @param columns - Full column declaration list.
 * @returns A new array of the visible column definitions, in declaration order.
 *   Empty when every column is hidden.
 */
const getVisibleColumns = <TRow, TColumnKey extends string>(
  columns: TableColumnDefinition<TRow, TColumnKey>[],
) => columns.filter(({ hidden }) => !hidden);

/**
 * Resolves the safe fixed width of a column and thereby classifies it.
 *
 * @param column - Column definition.
 * @returns The non-negative fixed width for a fixed column, or `null` when
 *   `widthPx` is absent/`null` — which is what marks the column flexible.
 */
const getFixedWidthPx = <TRow, TColumnKey extends string>({
  widthPx,
}: TableColumnDefinition<TRow, TColumnKey>) =>
  widthPx === undefined || widthPx === null ? null : Math.max(widthPx, 0);

/**
 * Resolves the enforced minimum width of a flexible column.
 *
 * @param column - Column definition.
 * @returns The declared `minWidthPx` clamped to a non-negative value, or
 *   {@link TABLE_DEFAULT_COLUMN_MIN_WIDTH_PX} when it is absent.
 */
const getFlexibleMinWidthPx = <TRow, TColumnKey extends string>({
  minWidthPx,
}: TableColumnDefinition<TRow, TColumnKey>) =>
  Math.max(minWidthPx ?? TABLE_DEFAULT_COLUMN_MIN_WIDTH_PX, 0);

/**
 * Resolves explicit pixel widths for the visible columns given the container width.
 *
 * Column semantics:
 * - Fixed (`widthPx`): exact track, never grows in phase one.
 * - Flexible (`minWidthPx`, optional `maxWidthPx`): holds its floor and grows with
 *   the container.
 *
 * Distribution of the space above the aggregate minimum happens in two phases:
 * 1. Flexible columns grow toward their `maxWidthPx` by equal-share water-filling —
 *    each round gives every column with remaining capacity an equal slice, and
 *    columns that fill up drop out of the next round. Uncapped flexible columns
 *    have infinite capacity and therefore absorb everything left.
 * 2. Once every flexible column is capped and space still remains, the leftover is
 *    shared equally by all non-rigid columns — fixed and flexible alike grow
 *    together. Rigid columns are excluded and keep their exact width.
 *
 * Both loops guard against non-termination: phase one stops when a round consumes
 * less than half a pixel, and residues below half a pixel are ignored throughout.
 *
 * When the container is narrower than the aggregate minimum (or has not been
 * measured yet, i.e. `0`), no growth occurs, base widths are kept and the table
 * reports its `minWidthPx` so the overflow-x container scrolls.
 *
 * @param visibleColumns - Filtered visible columns, in display order. Empty yields
 *   an empty template and zero widths.
 * @param containerWidthPx - Measured available width in pixels; `0` until measured.
 * @returns The resolved {@link TableLayout}: grid template, table width and minimum
 *   width.
 */
const resolveColumnWidths = <TRow, TColumnKey extends string>(
  visibleColumns: TableColumnDefinition<TRow, TColumnKey>[],
  containerWidthPx: number,
): TableLayout => {
  /** Per-column base widths: the fixed width, or the flexible floor. */
  const widths = visibleColumns.map((column) => {
    const fixedWidthPx = getFixedWidthPx(column);
    return fixedWidthPx !== null ? fixedWidthPx : getFlexibleMinWidthPx(column);
  });
  /** Aggregate minimum width: the sum of the base widths. */
  const minWidthPx = widths.reduce((total, width) => total + width, 0);
  /** Indexes of the flexible (non-fixed) columns, the phase-one participants. */
  const flexibleIndexes = visibleColumns
    .map((column, index) => (getFixedWidthPx(column) === null ? index : -1))
    .filter((index) => index >= 0);
  /** Remaining growth capacity of a column: `Infinity` when it declares no cap. */
  const remainingCapacity = (index: number) => {
    const { maxWidthPx } = visibleColumns[index] ?? {};
    return maxWidthPx === undefined
      ? Number.POSITIVE_INFINITY
      : Math.max(maxWidthPx - (widths[index] ?? 0), 0);
  };
  /** Space available above the aggregate minimum; `0` when the container is narrower. */
  let extra = containerWidthPx > minWidthPx ? containerWidthPx - minWidthPx : 0;

  // Phase 1: grow flexible columns toward their caps (equal water-filling).
  let active = flexibleIndexes.filter((index) => remainingCapacity(index) > 0);
  while (extra > 0.5 && active.length > 0) {
    const share = extra / active.length;
    let consumed = 0;
    const next: number[] = [];
    active.forEach((index) => {
      const added = Math.min(share, remainingCapacity(index));
      widths[index] = (widths[index] ?? 0) + added;
      consumed += added;
      if (remainingCapacity(index) > 0.5) next.push(index);
    });
    if (consumed < 0.5) break;
    extra -= consumed;
    active = next;
  }

  // Phase 2: leftover (all flexible columns capped) is shared equally by every
  // non-rigid column. Rigid columns keep their exact width on any screen.
  if (extra > 0.5) {
    const growableIndexes = visibleColumns
      .map((column, index) => (column.rigid ? -1 : index))
      .filter((index) => index >= 0);
    if (growableIndexes.length > 0) {
      const perColumn = extra / growableIndexes.length;
      growableIndexes.forEach((index) => {
        widths[index] = (widths[index] ?? 0) + perColumn;
      });
    }
  }

  return {
    gridTemplateColumns: widths.map((width) => `${width}px`).join(" "),
    tableWidthPx: Math.max(minWidthPx, containerWidthPx || minWidthPx),
    minWidthPx,
  };
};

/**
 * Resolves the alignment class map for a header or cell wrapper.
 *
 * @param align - Column alignment option; `undefined` or `"start"` yields no
 *   enabled class, leaving the default start alignment.
 * @returns A class map consumed by `classnames`.
 */
const getAlignmentClassMap = (align?: TableColumnAlignment) => ({
  [styles.alignEnd]: align === "end",
  [styles.alignCenter]: align === "center",
});

/**
 * Resolves header content from either a static node or a factory.
 *
 * @param column - Column definition.
 * @returns The node produced by calling `renderHeader` when it is a function,
 *   otherwise `renderHeader` itself.
 */
const resolveHeaderNode = <TRow, TColumnKey extends string>(
  column: TableColumnDefinition<TRow, TColumnKey>,
) =>
  typeof column.renderHeader === "function"
    ? column.renderHeader()
    : column.renderHeader;

/**
 * Renders one header cell.
 *
 * A component (not inline JSX) so it may call {@link useHoverHint}; when the column
 * carries a `headerHint` the hover-dwell handlers surface it in the status bar.
 * Otherwise the hook is a no-op and the cell is a plain header.
 *
 * @param props - `column`: the column definition backing this header cell.
 * @returns The header cell element, carrying the column's alignment class and its
 *   resolved header node.
 */
const TableHeaderCell = <TRow, TColumnKey extends string>({
  column,
}: {
  column: TableColumnDefinition<TRow, TColumnKey>;
}) => {
  /** Hover-dwell handlers for the header; a no-op object with no `headerHint`. */
  const hintHandlers = useHoverHint(column.headerHint);
  return (
    <div
      className={classnames(
        styles.headerCell,
        getAlignmentClassMap(column.align),
      )}
      // A HEADER CELL IS A CELL. It carries the same column marker as the body cells
      // below it, so one call-site rule sets the horizontal inset of a whole column
      // and the label cannot drift out of line with the values under it. Written as
      // two rules by the consumer, the two insets stop matching the first time one
      // of them is touched — which is exactly how the labels came to sit flush left
      // while every value below them was inset by half a gutter.
      data-column-key={column.key}
      {...hintHandlers}
    >
      {resolveHeaderNode(column)}
    </div>
  );
};

/** What one memoised row band needs; every field is a value or a memoised reference. */
interface RowCellsProps<TRow, TColumnKey extends string> {
  /** The row model to draw. */
  rowData: TRow;
  /** Visible columns, in display order. */
  columns: TableColumnDefinition<TRow, TColumnKey>[];
  /** The row's identity, used to key its cells. */
  rowKey: string;
  /** State classes the host puts on the row. */
  rowClassName: string | undefined;
  /** Whether this row is the one the host calls current. */
  isCurrent: boolean;
  /** The shared `grid-template-columns` value. */
  gridTemplate: string;
  /** Test-id prefix; absent, cells carry none. */
  tableTestId?: string;
}

/**
 * One row's band of cells. Inert layout: no role, no tab stop, no click handling —
 * what is pressable inside it is whatever the caller's cells put there.
 *
 * @param props - {@link RowCellsProps}.
 * @returns The row element.
 */
const RowCellsBand = <TRow, TColumnKey extends string>({
  rowData,
  columns,
  rowKey,
  rowClassName,
  isCurrent,
  gridTemplate,
  tableTestId,
}: RowCellsProps<TRow, TColumnKey>) => (
  <div
    className={classnames(styles.row, rowClassName)}
    style={{ gridTemplateColumns: gridTemplate }}
    aria-current={isCurrent ? "true" : undefined}
  >
    {columns.map((column) => (
      <div
        className={classnames(styles.cell, getAlignmentClassMap(column.align))}
        key={`${rowKey}-${column.key}`}
        data-column-key={column.key}
        data-testid={
          tableTestId ? `${tableTestId}-cell-${column.key}` : undefined
        }
      >
        {column.renderCell(rowData)}
      </div>
    ))}
  </div>
);

/**
 * The memoised band, as the card view already memoises a card.
 *
 * The list re-renders for reasons that move no row — a hover dwell, a poll that
 * changed nothing, an unrelated store write — and without this every row rebuilt
 * every cell each time. The cast preserves the generic signature, which `memo`
 * itself erases. The comparison is shallow and every prop above is a value or a
 * memoised reference, so a row repaints exactly when its model, its columns, its
 * classes or the column widths change.
 */
const RowCells = memo(RowCellsBand) as typeof RowCellsBand;

/**
 * Reusable grid table. Display-only: renders the rows it is given in the order it
 * is given, beneath the sticky header row; an optional pinned row opens the body and scrolls with it
 * to the top of the scrollport. Sorting and searching live upstream, and so does
 * any control a consumer composes into a header node.
 *
 * The container measures itself with a `ResizeObserver` (skipped where the API is
 * unavailable, in which case a single initial measurement stands) and re-resolves
 * the pixel tracks whenever its width or the column list changes.
 *
 * @template TRow - Row model type.
 * @template TColumnKey - Column key union type.
 * @param props - See {@link TableProps}.
 * @returns The scroll container wrapping the sized table: a sticky block holding
 *   the header row and any pinned row, followed by the body — the rendered rows, or
 *   the `noData` node when `rows` is empty, or nothing when `noData` is falsy.
 */
export default <TRow, TColumnKey extends string = string>({
  rows,
  columns,
  getRowKey,
  noData,
  className,
  getRowClassName = () => "",
  noDataClassName,
  tableTestId,
  pinnedRow,
  getRowIsCurrent = () => false,
  renderRowDrawer,
  renderRowLead,
  onRowPointerEnter,
  onRowPointerLeave,
}: TableProps<TRow, TColumnKey>) => {
  /** Scroll container element, measured to drive the two-phase width split. */
  const containerRef = useRef<HTMLDivElement>(null);
  /** Latest measured available width of the container (0 until first measure). */
  const [containerWidthPx, setContainerWidthPx] = useState(0);

  useEffect(() => {
    /** Container element observed for available-width changes. */
    const containerElement = containerRef.current;
    if (!containerElement) return;
    /**
     * Syncs the measured container width into state — but ONLY when the number actually
     * changed. A `ResizeObserver` fires on every frame of a pane resize, and writing the
     * same width back each time re-rendered the whole table, every row and every cell,
     * for a layout that had not moved. The comparison is exact because `clientWidth` is
     * an integer; the width is what the column split is computed from, so a change of one
     * pixel is a real change and is not swallowed.
     */
    const measure = () =>
      setContainerWidthPx((current) =>
        current === containerElement.clientWidth
          ? current
          : containerElement.clientWidth,
      );
    measure();
    if (typeof ResizeObserver === "undefined") return;
    const resizeObserver = new ResizeObserver(measure);
    resizeObserver.observe(containerElement);
    return () => resizeObserver.disconnect();
  }, []);

  /** Columns with `hidden: true` filtered out. */
  const visibleColumns = useMemo(() => getVisibleColumns(columns), [columns]);
  /** Resolved per-column widths for the current container width. */
  const tableLayout = useMemo(
    () => resolveColumnWidths(visibleColumns, containerWidthPx),
    [visibleColumns, containerWidthPx],
  );
  /** Shared grid-template-columns style applied to the header and every row. */
  const gridTemplateStyle: CSSProperties = {
    gridTemplateColumns: tableLayout.gridTemplateColumns,
  };
  /** Table sized to fill the container or reach its minimum width (then scrolls). */
  const tableSizeStyle: CSSProperties = {
    minWidth: `${tableLayout.minWidthPx}px`,
    width: `${tableLayout.tableWidthPx}px`,
  };
  /**
   * Renders one row's band of cells — body or pinned, identically: the caller's row
   * class, the shared grid template, and one cell per visible column carrying the
   * column key and, when `tableTestId` is set, the per-cell test id.
   *
   * @param rowData - The row model to draw.
   * @returns The row element.
   */
  const renderRowCells = (rowData: TRow) => (
    <RowCells
      rowData={rowData}
      columns={visibleColumns}
      rowKey={getRowKey(rowData)}
      rowClassName={getRowClassName(rowData)}
      isCurrent={getRowIsCurrent(rowData)}
      gridTemplate={tableLayout.gridTemplateColumns}
      tableTestId={tableTestId}
    />
  );
  /**
   * Renders one row as the list sees it: the band of cells alone, or — once the
   * consumer supplies `renderRowDrawer` — that band inside a slot that also holds
   * whatever goes beneath it and reports the pointer for the pair.
   *
   * The slot exists only in the second case, so a table with no drawer emits exactly
   * the markup it always did. It states WHICH list it belongs to (`data-row-slot` is
   * `"body"` or `"pinned"`), because a consumer's rule for the last row of the body
   * would otherwise also hit the pinned row, which is the only child of its own
   * container and therefore always last.
   *
   * @param rowData - The row model to draw.
   * @param slotKind - Which list this row belongs to.
   * @returns The row element (or its slot), keyed by `getRowKey(rowData)`.
   */
  const renderRow = (rowData: TRow, slotKind: "body" | "pinned" = "body") => {
    const rowKey = getRowKey(rowData);
    if (!renderRowDrawer)
      return <Fragment key={rowKey}>{renderRowCells(rowData)}</Fragment>;
    return (
      <div
        key={rowKey}
        className={styles.rowSlot}
        // The row's identity, in the markup, so a host that re-shapes its list can put
        // the same item back under the reader's eye afterwards.
        data-item={rowKey}
        data-row-slot={slotKind}
        onMouseEnter={() => onRowPointerEnter?.(rowData)}
        onMouseLeave={() => onRowPointerLeave?.(rowData)}
      >
        {renderRowLead?.(rowData)}
        {renderRowCells(rowData)}
        {renderRowDrawer(rowData)}
      </div>
    );
  };
  return (
    <div ref={containerRef} className={classnames(styles.table, className)}>
      <div
        className={styles.grid}
        style={tableSizeStyle}
        data-testid={tableTestId}
      >
        <div className={styles.stickyTop}>
          <div className={styles.headerRow} style={gridTemplateStyle}>
            {visibleColumns.map((column) => (
              <TableHeaderCell key={column.key} column={column} />
            ))}
          </div>
        </div>
        <div className={styles.rows}>
          {pinnedRow != null && (
            <div
              className={styles.pinnedRow}
              data-testid={tableTestId ? `${tableTestId}-pinned` : undefined}
            >
              {renderRow(pinnedRow, "pinned")}
            </div>
          )}
          {rows.length ? (
            rows.map((rowData) => renderRow(rowData))
          ) : noData ? (
            <div className={classnames(styles.noData, noDataClassName)}>
              {noData}
            </div>
          ) : null}
        </div>
      </div>
    </div>
  );
};
