/**
 * A GitHub-style calendar: week columns, day rows, each day a square in a colour step; a
 * highlighted day carries a ring. Column labels sit above their column, row labels on the left.
 * Hover shows the text the caller gives for that day.
 */
import {
  CHART,
  chartStyles,
  useTooltip,
  useWidth,
} from "@/modules/stats/components/chart";

/** One day square. */
export interface CalendarDatum {
  key: string;
  step: number;
  highlight: boolean;
}

/** Props of {@link Calendar}. */
interface CalendarProps {
  /** Week columns of 7 rows; `null` = outside the range. */
  columns: (CalendarDatum | null)[][];
  /** Labels above columns. */
  columnLabels: { column: number; label: string }[];
  /** Labels of rows, by row index. */
  rowLabels: { row: number; label: string }[];
  /** Tooltip and accessible text of a square. */
  describe: (datum: CalendarDatum, row: number) => string;
  ariaLabel: string;
}

/**
 * @param props - {@link CalendarProps}.
 * @returns The calendar.
 */
export const Calendar = ({
  columns,
  columnLabels,
  rowLabels,
  describe,
  ariaLabel,
}: CalendarProps) => {
  const { ref, width } = useWidth<HTMLDivElement>();
  const tooltip = useTooltip();
  const { left, top, gap, minCell, maxCell, radius } = CHART.calendar;
  const count = Math.max(1, columns.length);
  const cell = Math.max(
    minCell,
    Math.min(maxCell, (width - left) / count - gap),
  );
  const pitch = cell + gap;
  const rows = Math.max(0, ...columns.map((column) => column.length));
  return (
    <div ref={ref} className={chartStyles.box} data-chart={"calendar"}>
      {width > 0 ? (
        <svg
          className={chartStyles.svg}
          width={left + pitch * count}
          height={top + pitch * rows}
          role={"img"}
          aria-label={ariaLabel}
        >
          {columnLabels.map((entry) => (
            <text
              key={`${entry.column}:${entry.label}`}
              className={chartStyles.label}
              x={left + entry.column * pitch}
              y={top - 6}
            >
              {entry.label}
            </text>
          ))}
          {rowLabels.map((entry) => (
            <text
              key={entry.row}
              className={chartStyles.label}
              x={0}
              y={top + entry.row * pitch + cell / 2}
              dy={"0.32em"}
            >
              {entry.label}
            </text>
          ))}
          {columns.map((column, columnIndex) =>
            column.map((datum, row) =>
              datum ? (
                <rect
                  key={datum.key}
                  className={chartStyles.stepCell}
                  data-step={datum.step}
                  data-highlight={datum.highlight}
                  x={left + columnIndex * pitch}
                  y={top + row * pitch}
                  width={cell}
                  height={cell}
                  rx={radius}
                  aria-label={describe(datum, row)}
                  onPointerMove={(event) =>
                    tooltip.show(event, describe(datum, row))
                  }
                  onPointerLeave={tooltip.hide}
                />
              ) : null,
            ),
          )}
        </svg>
      ) : null}
      {tooltip.element}
    </div>
  );
};
