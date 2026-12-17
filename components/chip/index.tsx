/**
 * @file chip — the one chip of the workspace: a short word or value (a status, a code, a date, a
 * study's role, a place) on a soft plate, in the monospace face at the chip step and always in
 * capitals, one height, one inset and one radius everywhere. An optional glyph names its kind; an
 * optional trailing value (a count, a countdown) stays whole while the label ends in an ellipsis.
 * Impersonal: the words, the tone and any retint (`--chipColor`, `--chipPlate`) come from the
 * consumer. A skeleton draws it with a sample value and `SKELETON_FILL` (`components/skeleton`).
 */
import classnames from "classnames";
import type { HTMLAttributes, ReactNode } from "react";
import styles from "@/components/chip/index.module.scss";

/**
 * A chip's tone: `neutral` (the quiet default), `accent` (the brand tint), `success` (a positive
 * outcome only, the green), `warn`, `error`.
 */
export type ChipTone = "neutral" | "accent" | "success" | "warn" | "error";

/** Props of {@link Chip}. */
export interface ChipProps extends Omit<
  HTMLAttributes<HTMLSpanElement>,
  "title"
> {
  /** Plate and ink; absent, `neutral`. */
  tone?: ChipTone;
  /** A small glyph before the label (an icon or a dot), centred on the capitals; absent, none. */
  glyph?: ReactNode;
  /** A value after the label that is never cut (a count, a countdown); absent, none. */
  trailing?: ReactNode;
  /** The label; ends in an ellipsis when the chip runs out of room. */
  children: ReactNode;
  /** Call-site layout and the `--chipColor` / `--chipPlate` retint hooks. */
  className?: string;
}

/**
 * @param props - {@link ChipProps}; other span attributes pass through (a hint as `data-hint`,
 *   never a native `title`).
 * @returns The chip, its tone in `data-tone`.
 */
export const Chip = ({
  tone = "neutral",
  glyph,
  trailing,
  children,
  className,
  ...rest
}: ChipProps) => (
  <span
    {...rest}
    className={classnames(styles.chip, className)}
    data-tone={tone}
  >
    {glyph ? (
      <span className={styles.glyph} aria-hidden={"true"}>
        {glyph}
      </span>
    ) : null}
    <span className={classnames(styles.label, "truncate")}>{children}</span>
    {trailing !== undefined && trailing !== null ? (
      <span className={styles.trailing}>{trailing}</span>
    ) : null}
  </span>
);

export default Chip;
