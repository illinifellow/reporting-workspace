/**
 * Skeleton primitives: filled shapes that stand in for content while it loads.
 *
 * Shapes: `plate` (a tile or card), `bar` (a line of text), `chip` (a status chip), `row` (a list
 * row: a chip and two bars), `square` (an icon button: a glyph-sized mark in its box), `label` (a
 * control's text, as tall as a glyph, beside it in a text button), and `SkeletonGrid` (rows of shapes). They read the same tokens as
 * the content they sketch (radii, spacing, control height), breathe with one shared animation, and
 * are inert: no hover, no pointer cursor, no text selection, no title, hidden from assistive
 * technology, while still covering (and blocking) whatever sits beneath. Real content replaces a
 * skeleton in the same box, so nothing jumps.
 */
import type { CSSProperties } from "react";
import styles from "@/components/skeleton/index.module.scss";

/** Skeleton shape. */
export type SkeletonShape =
  "plate" | "bar" | "chip" | "row" | "square" | "label";

/** Props of {@link Skeleton}. */
export interface SkeletonProps {
  /** Shape. */
  shape: SkeletonShape;
  /** Width as a CSS length (a bar's line length); defaults to the shape's own. */
  width?: string;
  /** Height as a CSS length (a plate's size); defaults to the shape's own. */
  height?: string;
  /** Extra class from the consumer. */
  className?: string;
}

/**
 * One skeleton shape.
 *
 * @param props - {@link SkeletonProps}.
 * @returns The shape; a `row` holds a chip and two bars.
 */
export const Skeleton = ({
  shape,
  width,
  height,
  className,
}: SkeletonProps) => {
  const style = {
    ...(width ? { "--skeletonWidth": width } : {}),
    ...(height ? { "--skeletonHeight": height } : {}),
  } as CSSProperties;
  const classes = [styles.skeleton, styles[`_${shape}`], className]
    .filter(Boolean)
    .join(" ");
  if (shape !== "row")
    return (
      <span
        className={classes}
        style={style}
        aria-hidden={"true"}
        data-skeleton={shape}
      />
    );
  return (
    <span
      className={classes}
      style={style}
      aria-hidden={"true"}
      data-skeleton={shape}
    >
      <span className={`${styles.skeleton} ${styles._chip}`} />
      <span className={`${styles.skeleton} ${styles._bar}`} />
      <span className={`${styles.skeleton} ${styles._bar} ${styles._short}`} />
    </span>
  );
};

/** Props of {@link SkeletonGrid}. */
export interface SkeletonGridProps {
  /** Number of items. */
  count: number;
  /** Shape of every item. */
  shape: SkeletonShape;
  /** Item height for plates. */
  height?: string;
  /** Extra class from the consumer. */
  className?: string;
}

/**
 * A column of skeleton items with the shared gap.
 *
 * @param props - {@link SkeletonGridProps}.
 * @returns The grid, hidden from assistive technology.
 */
export const SkeletonGrid = ({
  count,
  shape,
  height,
  className,
}: SkeletonGridProps) => (
  <span
    className={[styles.grid, className].filter(Boolean).join(" ")}
    aria-hidden={"true"}
    data-skeleton={"grid"}
  >
    {Array.from({ length: count }, (_unused, index) => (
      <Skeleton key={index} shape={shape} height={height} />
    ))}
  </span>
);
