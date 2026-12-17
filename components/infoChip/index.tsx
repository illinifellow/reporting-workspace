/**
 * A quiet value chip: one short value (a code, a date, a count) on a soft plate, monospace, with an
 * optional glyph naming its kind. The value ends in an ellipsis when the chip runs out of room.
 */
import classnames from "classnames";
import type { HTMLAttributes, ReactNode } from "react";
import styles from "@/components/infoChip/index.module.scss";

/** Props of {@link InfoChip}. */
export interface InfoChipProps extends Omit<
  HTMLAttributes<HTMLSpanElement>,
  "title"
> {
  /** A small glyph before the value saying what it is; omitted when absent. */
  glyph?: ReactNode;
  /** The value. */
  children: ReactNode;
  className?: string;
}

/**
 * @param props - {@link InfoChipProps}; other span attributes pass through (a hint as `data-hint`,
 *   never a native `title`).
 * @returns The chip.
 */
export const InfoChip = ({
  glyph,
  children,
  className,
  ...rest
}: InfoChipProps) => (
  <span
    {...rest}
    className={classnames(
      styles.infoChip,
      { [styles._glyph]: Boolean(glyph) },
      className,
    )}
  >
    {glyph}
    <span className={classnames(styles.value, "truncate")}>{children}</span>
  </span>
);

export default InfoChip;
