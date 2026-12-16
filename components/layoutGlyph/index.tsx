/**
 * @file LayoutGlyph — a schematic of a rows × columns arrangement: a tiny grid of cells.
 * Universal: it draws whatever dimensions it is given and knows nothing about what the
 * cells stand for; the consumer names it through `label`.
 */
import classnames from "classnames";
import styles from "@/components/layoutGlyph/index.module.scss";

/** Props for {@link LayoutGlyph}. */
export interface LayoutGlyphProps {
  /** Rows of cells, a positive integer. */
  rows: number;
  /** Columns of cells, a positive integer. */
  columns: number;
  /** Accessible name of the picture — what the arrangement is, in the consumer's words. */
  label: string;
  /** Consumer hook for placement. */
  className?: string;
}

/**
 * Draws `rows × columns` cells in a fixed square, so a 2×1 and a 1×3 read at a glance.
 * @param props - {@link LayoutGlyphProps}: the grid's `rows` and `columns`, its accessible `label`
 *   and an optional `className`.
 * @returns A `role="img"` element named by `label`.
 */
export const LayoutGlyph = ({
  rows,
  columns,
  label,
  className,
}: LayoutGlyphProps) => (
  <span
    role={"img"}
    aria-label={label}
    className={classnames(styles.layoutGlyph, className)}
    data-rows={rows}
    data-columns={columns}
  >
    {Array.from({ length: rows * columns }, (_, index) => (
      <i key={index} />
    ))}
  </span>
);

export default LayoutGlyph;
