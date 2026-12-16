/**
 * A heat map: labelled rows and columns, each cell in a colour step; cells without data stay
 * empty. Hover shows the text the caller gives for a cell.
 */
import {
  CHART,
  chartStyles,
  useTooltip,
  useWidth,
} from "@/modules/stats/components/chart";

/** A row or a column. */
export interface HeatmapAxisEntry {
  key: string;
  label: string;
}

/** Props of {@link Heatmap}. */
interface HeatmapProps {
  rows: HeatmapAxisEntry[];
  columns: HeatmapAxisEntry[];
  /** Step of a cell (0 or absent = no data). */
  stepOf: (row: string, column: string) => number;
  /** Tooltip and accessible text of a cell with data. */
  describe: (row: string, column: string) => string;
  ariaLabel: string;
}

/**
 * @param props - {@link HeatmapProps}.
 * @returns The heat map.
 */
export const Heatmap = ({
  rows,
  columns,
  stepOf,
  describe,
  ariaLabel,
}: HeatmapProps) => {
  const { ref, width } = useWidth<HTMLDivElement>();
  const tooltip = useTooltip();
  const { left, top, gap, row, minPitch, labelPitch, radius } = CHART.heatmap;
  const pitch = Math.max(
    minPitch,
    (width - left) / Math.max(1, columns.length),
  );
  const cell = pitch - gap;
  const labelEvery = Math.ceil(labelPitch / pitch);
  return (
    <div ref={ref} className={chartStyles.box} data-chart={"heatmap"}>
      {width > 0 ? (
        <svg
          className={chartStyles.svg}
          width={width}
          height={top + rows.length * (row + gap)}
          role={"img"}
          aria-label={ariaLabel}
        >
          {columns.map((column, index) =>
            index % labelEvery === 0 ? (
              <text
                key={column.key}
                className={chartStyles.axisText}
                x={left + index * pitch + cell / 2}
                y={top - 6}
                textAnchor={"middle"}
              >
                {column.label}
              </text>
            ) : null,
          )}
          {rows.map((entry, rowIndex) => (
            <g key={entry.key}>
              <text
                className={chartStyles.label}
                x={0}
                y={top + rowIndex * (row + gap) + row / 2}
                dy={"0.32em"}
              >
                {entry.label}
              </text>
              {columns.map((column, index) => {
                const step = stepOf(entry.key, column.key);
                return (
                  <rect
                    key={column.key}
                    className={chartStyles.stepCell}
                    data-step={step}
                    x={left + index * pitch}
                    y={top + rowIndex * (row + gap)}
                    width={cell}
                    height={row}
                    rx={radius}
                    aria-label={
                      step ? describe(entry.key, column.key) : undefined
                    }
                    onPointerMove={
                      step
                        ? (event) =>
                            tooltip.show(event, describe(entry.key, column.key))
                        : undefined
                    }
                    onPointerLeave={tooltip.hide}
                  />
                );
              })}
            </g>
          ))}
        </svg>
      ) : null}
      {tooltip.element}
    </div>
  );
};
