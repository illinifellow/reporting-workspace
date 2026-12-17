"use client";
/**
 * @file DataGrid: rows of cells laid on one column grid shared with a sticky header. Column widths
 * are computed from the measured width (fixed columns keep theirs, flexible ones share the rest up
 * to their maximum, then every non-rigid column takes an equal part of what remains). Rows are
 * inert layout; a row can carry a lead and a drawer, and one row can be pinned above the rest.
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
  type RefObject,
} from "react";
import { useHoverHint } from "@/components/hoverHint";
import { Skeleton } from "@/components/skeleton";
import styles from "@/components/datagrid/index.module.scss";

/** Horizontal placement of a column's content. */
type CellAlign = "start" | "end" | "center";

/** One column. */
export interface DataGridColumn<Row, Id extends string = string> {
  /** Column identity (React key, `data-column-key`, test ids). */
  id: Id;
  /** Header content, or a function drawing it (e.g. a sort button). */
  heading: (() => ReactNode) | ReactNode;
  /** Hover hint of the header; absent: none. */
  headingHint?: string;
  /** Draws the cell of a row. */
  cell: (row: Row) => ReactNode;
  /** Fixed width in em (the grid's type size); absent: the column is flexible. */
  width?: number;
  /** Least width of a flexible column in em; default {@link DEFAULT_MIN_WIDTH}. */
  minWidth?: number;
  /** Most a flexible column grows to in em; absent: no limit. */
  maxWidth?: number;
  /** Keeps a fixed column out of the final equal share of leftover width. */
  rigid?: boolean;
  /** Content placement; default `start`. */
  align?: CellAlign;
  /** Leaves the column out entirely. */
  hidden?: boolean;
  /**
   * The column's mark in a placeholder row: a text bar (`bar`, the default) or a chip (`chip`),
   * at `placeholderWidth` (a CSS length; default the shape's own).
   */
  placeholder?: "bar" | "chip";
  placeholderWidth?: string;
  /**
   * The cell as a placeholder row draws it, in place of `placeholder`: the consumer's sketch of
   * the cell at a typical value (a filled run of text, a filled chip), so the arriving cell lands
   * on it; absent: the `placeholder` mark.
   */
  placeholderCell?: ReactNode;
}

/** Props of {@link DataGrid}. */
export interface DataGridProps<Row, Id extends string = string> {
  /** Rows in display order. */
  rows: Row[];
  /** Columns in display order. */
  columns: DataGridColumn<Row, Id>[];
  /** Stable key of a row. */
  rowId: (row: Row) => string;
  /** Shown instead of rows when there are none; `null` shows nothing. */
  empty: ReactNode;
  /** Extra class on the root. */
  className?: string;
  /** Extra class per row. */
  rowClassName?: (row: Row) => string | undefined;
  /** Extra class on the empty block. */
  emptyClassName?: string;
  /** `data-testid` of the grid; cells get `<testId>-cell-<id>`, the pinned row `<testId>-pinned`. */
  testId?: string;
  /** Row drawn above the body; absent: none. */
  pinned?: Row | null;
  /** Marks a row `aria-current`. */
  isCurrent?: (row: Row) => boolean;
  /**
   * Content under a row; when given, each row and its lead and drawer share one slot
   * (`data-row-slot` `body` or `pinned`) that reports the pointer.
   */
  drawer?: (row: Row) => ReactNode;
  /** Content before a row's cells inside its slot (only with `drawer`). */
  lead?: (row: Row) => ReactNode;
  /** Pointer entered a row's slot. */
  onRowEnter?: (row: Row) => void;
  /** Pointer left a row's slot. */
  onRowLeave?: (row: Row) => void;
  /**
   * Rows still to come: drawn after the rows as placeholders of the real row's height, one mark
   * per column at its width and alignment; 0 or absent: none.
   */
  placeholders?: number;
  /**
   * Goes on the body that holds the rows and placeholder rows as its direct children, so a host
   * can count how many placeholder rows fill its pane.
   */
  bodyRef?: RefObject<HTMLDivElement>;
}

/** Computed track sizes. */
interface GridSizing {
  /** `grid-template-columns` of every row and the header. */
  tracks: string;
  /** Width of the grid, px. */
  width: number;
  /** Sum of every column's least width, px. */
  minWidth: number;
}

/** Least width of a flexible column without its own, px. */
const DEFAULT_MIN_WIDTH = 4.5;

/**
 * The least width a set of columns takes: each fixed column at its width, each flexible one at
 * its least width. A host shows the grid only while its room holds this (plus the rows' insets).
 *
 * @param columns - The columns' widths (`width` fixed, else `minWidth`, else the default least).
 * @returns The sum, em (times {@link useEmSize}'s px for the room it needs).
 */
export const gridMinWidth = (
  columns: readonly Pick<
    DataGridColumn<unknown>,
    "width" | "minWidth" | "hidden"
  >[],
) =>
  columns
    .filter(({ hidden }) => !hidden)
    .reduce(
      (sum, { width, minWidth }) =>
        sum + Math.max(width ?? minWidth ?? DEFAULT_MIN_WIDTH, 0),
      0,
    );

/** Below this many px a leftover is treated as none. */
/**
 * Follows the type size of the element an {@link EmProbe} sits in: the probe is 1em wide, so its
 * `ResizeObserver` fires whenever the text size changes (Settings → Display), not only on resize.
 *
 * @returns A ref for the probe and 1em in px (0 before the first measurement).
 */
export const useEmSize = () => {
  const probeRef = useRef<HTMLSpanElement>(null);
  const [em, setEm] = useState(0);
  useEffect(() => {
    const probe = probeRef.current;
    if (!probe) return;
    const measure = () => setEm(probe.getBoundingClientRect().width);
    measure();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(measure);
    observer.observe(probe);
    return () => observer.disconnect();
  }, []);
  return [probeRef, em] as const;
};

/**
 * An invisible 1em-wide mark measured by {@link useEmSize}.
 *
 * @param props - `probeRef`: the ref {@link useEmSize} returned.
 * @returns The mark.
 */
export const EmProbe = ({
  probeRef,
}: {
  probeRef: RefObject<HTMLSpanElement>;
}) => <span ref={probeRef} className={styles.emProbe} aria-hidden={"true"} />;

const EPSILON = 0.5;

/**
 * Track sizes for a width.
 *
 * @param columns - Visible columns.
 * @param available - Measured width, px (0 before the first measure).
 * @returns The sizing; widths never fall below each column's least width.
 */
const sizeColumns = <Row, Id extends string>(
  columns: DataGridColumn<Row, Id>[],
  availablePx: number,
  em: number,
): GridSizing => {
  const available = em > 0 ? availablePx / em : 0;
  const fixedOf = (column: DataGridColumn<Row, Id>) =>
    column.width == null ? null : Math.max(column.width, 0);
  const widths = columns.map(
    (column) =>
      fixedOf(column) ?? Math.max(column.minWidth ?? DEFAULT_MIN_WIDTH, 0),
  );
  const minWidth = widths.reduce((sum, width) => sum + width, 0);
  const room = (index: number) => {
    const { maxWidth } = columns[index] ?? {};
    return maxWidth === undefined
      ? Infinity
      : Math.max(maxWidth - widths[index], 0);
  };
  let spare = Math.max(available - minWidth, 0);
  let growing = columns
    .map((column, index) => (fixedOf(column) === null ? index : -1))
    .filter((index) => index >= 0 && room(index) > 0);
  while (spare > EPSILON && growing.length) {
    const share = spare / growing.length;
    let used = 0;
    growing.forEach((index) => {
      const added = Math.min(share, room(index));
      widths[index] += added;
      used += added;
    });
    if (used < EPSILON) break;
    spare -= used;
    growing = growing.filter((index) => room(index) > EPSILON);
  }
  const soft = columns
    .map((column, index) => (column.rigid ? -1 : index))
    .filter((index) => index >= 0);
  if (spare > EPSILON && soft.length)
    soft.forEach((index) => (widths[index] += spare / soft.length));
  return {
    tracks: widths.map((width) => `${width}em`).join(" "),
    width: Math.max(minWidth, available || minWidth),
    minWidth,
  };
};

/** @returns Alignment classes of a cell. */
const alignClasses = (align?: CellAlign) => ({
  [styles.toEnd]: align === "end",
  [styles.toCenter]: align === "center",
});

/**
 * A header cell; a component so it can hold the hover-hint hook.
 *
 * @param props.column - Its column.
 * @returns The cell.
 */
const HeadingCell = <Row, Id extends string>({
  column,
}: {
  column: DataGridColumn<Row, Id>;
}) => (
  <div
    className={classnames(styles.heading, alignClasses(column.align))}
    data-column-key={column.id}
    {...useHoverHint(column.headingHint)}
  >
    {typeof column.heading === "function" ? column.heading() : column.heading}
  </div>
);

/** Props of {@link RowCells}. */
interface RowCellsProps<Row, Id extends string> {
  row: Row;
  columns: DataGridColumn<Row, Id>[];
  id: string;
  className: string | undefined;
  current: boolean;
  tracks: string;
  testId?: string;
}

/**
 * One row of cells, memoised so unchanged rows skip rendering.
 *
 * @param props - {@link RowCellsProps}.
 * @returns The row.
 */
const RowCells = memo(
  <Row, Id extends string>({
    row,
    columns,
    id,
    className,
    current,
    tracks,
    testId,
  }: RowCellsProps<Row, Id>) => (
    <div
      className={classnames(styles.row, className)}
      style={{ gridTemplateColumns: tracks }}
      aria-current={current ? "true" : undefined}
    >
      {columns.map((column) => (
        <div
          className={classnames(styles.cell, alignClasses(column.align))}
          key={`${id}-${column.id}`}
          data-column-key={column.id}
          data-testid={testId ? `${testId}-cell-${column.id}` : undefined}
        >
          {column.cell(row)}
        </div>
      ))}
    </div>
  ),
) as <Row, Id extends string>(props: RowCellsProps<Row, Id>) => ReactNode;

/**
 * @param props - {@link DataGridProps}.
 * @returns The grid; it measures its own width with a `ResizeObserver` (disconnected on unmount).
 */
export const DataGrid = <Row, Id extends string = string>({
  rows,
  columns,
  rowId,
  empty,
  className,
  rowClassName = () => "",
  emptyClassName,
  testId,
  pinned,
  isCurrent = () => false,
  drawer,
  lead,
  onRowEnter,
  onRowLeave,
  placeholders = 0,
  bodyRef,
}: DataGridProps<Row, Id>) => {
  const rootRef = useRef<HTMLDivElement>(null);
  const [available, setAvailable] = useState(0);
  const [emProbeRef, em] = useEmSize();
  useEffect(() => {
    const root = rootRef.current;
    if (!root) return;
    const measure = () => setAvailable(root.clientWidth);
    measure();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(measure);
    observer.observe(root);
    return () => observer.disconnect();
  }, []);
  const shown = useMemo(
    () => columns.filter(({ hidden }) => !hidden),
    [columns],
  );
  const sizing = useMemo(
    () => sizeColumns(shown, available, em),
    [shown, available, em],
  );
  const cellsOf = (row: Row) => (
    <RowCells
      row={row}
      columns={shown}
      id={rowId(row)}
      className={rowClassName(row)}
      current={isCurrent(row)}
      tracks={sizing.tracks}
      testId={testId}
    />
  );
  const rowOf = (row: Row, slot: "body" | "pinned" = "body") => {
    const id = rowId(row);
    if (!drawer) return <Fragment key={id}>{cellsOf(row)}</Fragment>;
    return (
      <div
        key={id}
        className={styles.slot}
        data-item={id}
        data-row-slot={slot}
        onMouseEnter={() => onRowEnter?.(row)}
        onMouseLeave={() => onRowLeave?.(row)}
      >
        {lead?.(row)}
        {cellsOf(row)}
        {drawer(row)}
      </div>
    );
  };
  return (
    <div ref={rootRef} className={classnames(styles.datagrid, className)}>
      <EmProbe probeRef={emProbeRef} />
      <div
        className={styles.sheet}
        style={
          {
            minWidth: `${sizing.minWidth}em`,
            width: `${sizing.width}em`,
          } as CSSProperties
        }
        data-testid={testId}
      >
        <div className={styles.head}>
          <div
            className={styles.headings}
            style={{ gridTemplateColumns: sizing.tracks }}
          >
            {shown.map((column) => (
              <HeadingCell key={column.id} column={column} />
            ))}
          </div>
        </div>
        <div ref={bodyRef} className={styles.body}>
          {pinned != null && (
            <div
              className={styles.pinned}
              data-testid={testId ? `${testId}-pinned` : undefined}
            >
              {rowOf(pinned, "pinned")}
            </div>
          )}
          {rows.length ? (
            rows.map((row) => rowOf(row))
          ) : empty && !placeholders ? (
            <div className={classnames(styles.empty, emptyClassName)}>
              {empty}
            </div>
          ) : null}
          {Array.from({ length: placeholders }, (_unused, index) => (
            <div
              key={`placeholder${index}`}
              className={classnames(styles.row, styles._placeholder)}
              style={{ gridTemplateColumns: sizing.tracks }}
              data-placeholder
              aria-hidden={"true"}
            >
              {shown.map((column) => (
                <div
                  key={column.id}
                  className={classnames(
                    styles.cell,
                    alignClasses(column.align),
                  )}
                  data-column-key={column.id}
                >
                  {column.placeholderCell ?? (
                    <Skeleton
                      shape={column.placeholder ?? "bar"}
                      width={column.placeholderWidth}
                    />
                  )}
                </div>
              ))}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
};

export default DataGrid;
