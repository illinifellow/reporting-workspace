/**
 * Skeleton primitives: filled shapes that stand in for content while it loads.
 *
 * Shapes: `plate` (a tile or card), `bar` (a line of text), `chip` (a status chip), `row` (a list
 * row: a chip and two bars), `square` (an icon button: a glyph-sized mark in its box), `label` (a
 * control's text, as tall as a glyph, beside it in a text button), `SkeletonGrid` (rows of shapes),
 * `SkeletonButton` (a labelled button's plate, as wide as its label), `SkeletonStrip` (a pane
 * header's band), `SkeletonText` (a run of text, its words unseen in a filled inline box) and
 * `SKELETON_FILL` (a class that draws a real control, rendered with a sample value, as a filled
 * plate of its own size); `useSkeletonFit` (in `fit.ts`) counts the items that fill a pane. They read the same tokens as
 * the content they sketch (radii, spacing, control height), breathe with one shared animation, and
 * are inert: no hover, no pointer cursor, no text selection, no title, hidden from assistive
 * technology, while still covering (and blocking) whatever sits beneath. Real content replaces a
 * skeleton in the same box, so nothing jumps.
 */
import type { CSSProperties, ReactNode } from "react";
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

/** Size of the button a {@link SkeletonButton} stands in for, as the button's own size keys. */
export type SkeletonButtonSize = "regular" | "small" | "mini";

/** Props of {@link SkeletonButton}. */
export interface SkeletonButtonProps {
  /**
   * The label the arriving button carries. It is laid out unseen inside the plate, so the plate is
   * as wide as the button in every language, with no width to keep up to date.
   */
  word: string;
  /** Whether the arriving button leads with a glyph; the plate keeps its square too. */
  glyph?: boolean;
  /** The arriving button's size; defaults to `regular`. */
  size?: SkeletonButtonSize;
  /** Extra class from the consumer. */
  className?: string;
}

/**
 * A plate in place of one labelled button, at that button's own width and height: it reads the
 * button's tokens (height, padding, gap, glyph, type) and holds the label unseen.
 *
 * @param props - {@link SkeletonButtonProps}.
 * @returns The plate, inert and hidden from assistive technology.
 */
export const SkeletonButton = ({
  word,
  glyph = false,
  size = "regular",
  className,
}: SkeletonButtonProps) => (
  <span
    className={[styles.skeleton, styles._button, className]
      .filter(Boolean)
      .join(" ")}
    aria-hidden={"true"}
    data-skeleton={"button"}
    data-size={size}
  >
    {glyph ? <span className={styles.buttonGlyph} /> : null}
    <span className={styles.buttonWord}>{word}</span>
  </span>
);

/** Props of {@link SkeletonStrip}. */
export interface SkeletonStripProps {
  /** Width of the title's bar as a CSS length; omitted, the strip draws no title. */
  title?: string;
  /** How many icon buttons trail the strip; defaults to none. */
  tools?: number;
  /** Further plates placed between the title and the icon buttons (labelled buttons, chips). */
  children?: ReactNode;
  /** Extra class from the consumer (its padding or height when the header differs). */
  className?: string;
}

/**
 * A pane header's band in sketch: the header's height and insets, a title bar at the start, the
 * consumer's plates after it, and the icon buttons at the end.
 *
 * @param props - {@link SkeletonStripProps}.
 * @returns The strip, inert and hidden from assistive technology.
 */
export const SkeletonStrip = ({
  title,
  tools = 0,
  children,
  className,
}: SkeletonStripProps) => (
  <span
    className={[styles.strip, className].filter(Boolean).join(" ")}
    aria-hidden={"true"}
    data-skeleton={"strip"}
  >
    {title ? (
      <Skeleton shape={"bar"} width={title} className={styles.stripTitle} />
    ) : null}
    {children}
    <span className={styles.stripTools}>
      {Array.from({ length: tools }, (_unused, index) => (
        <Skeleton key={index} shape={"square"} />
      ))}
    </span>
  </span>
);

/** Props of {@link SkeletonText}. */
export interface SkeletonTextProps {
  /**
   * The words (or a sample of them) the arriving text holds. Laid out unseen inside an inline box
   * filled in the skeleton colour, so the box takes the text's own width, line and baseline.
   */
  children: ReactNode;
  /** Extra class from the consumer. */
  className?: string;
}

/**
 * A run of text in sketch: an inline box as wide and as tall as its words, set in the face of the
 * element around it, the words themselves unseen.
 *
 * @param props - {@link SkeletonTextProps}.
 * @returns The inline box, inert and hidden from assistive technology.
 */
export const SkeletonText = ({ children, className }: SkeletonTextProps) => (
  <span
    className={[styles.text, className].filter(Boolean).join(" ")}
    aria-hidden={"true"}
    data-skeleton={"text"}
  >
    {children}
  </span>
);

/**
 * Class that turns a real control (a chip, a badge), rendered with a sample value, into a sketch of
 * itself: its box filled in the skeleton colour and breathing, its text and glyphs unseen, inert. The
 * plate is the control's exact size because it is the control.
 */
export const SKELETON_FILL = styles.fill;
