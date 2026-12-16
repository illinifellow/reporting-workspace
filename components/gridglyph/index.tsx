/**
 * @file GridGlyph: a small picture of an arrangement of rows × columns, drawn as square cells in a
 * fixed box, so a 2×1 and a 1×3 read at a glance side by side.
 *
 * Impersonal: it draws the counts it is given; the caller names what they stand for.
 */
import classnames from "classnames";
import styles from "@/components/gridglyph/index.module.scss";

/** Props of {@link GridGlyph}. */
export interface GridGlyphProps {
  /** Rows of cells, a positive integer. */
  rows: number;
  /** Columns of cells, a positive integer. */
  columns: number;
  /** Accessible name: what the arrangement is, in the caller's words. */
  label: string;
  /** Extra class for placement. */
  className?: string;
}

/**
 * Draws the arrangement.
 *
 * @param props - See {@link GridGlyphProps}.
 * @returns An image element named by `label`.
 */
export const GridGlyph = ({
  rows,
  columns,
  label,
  className,
}: GridGlyphProps) => (
  <span
    role={"img"}
    aria-label={label}
    className={classnames(styles.gridglyph, className)}
    data-rows={rows}
    data-columns={columns}
  >
    {Array.from({ length: rows * columns }, (_, cell) => (
      <i key={cell} />
    ))}
  </span>
);

export default GridGlyph;
