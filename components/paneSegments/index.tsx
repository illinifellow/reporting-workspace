"use client";
/**
 * @file workstation/components/paneSegments — the composition rule for a pane header's line of
 * text: a chain of segments joined by a middle dot.
 *
 * WHAT IT IS. One pane header reads `Viewer`; another reads
 * `Viewer · 51748532 · PRIORS-PAT-A`. Both are the same thing — a list of facts about
 * the pane — and this renders that list, putting a separator BETWEEN each pair and
 * never before the first or after the last.
 *
 * WHY IT EXISTS. A separator pasted into a string at each call site would make every
 * surface remember to add one between two facts and drop it when a fact is missing,
 * and a pane with two segments and a pane with four would look right only for as long
 * as everyone remembered. A header that joins what it is given is right by
 * construction, and the surfaces name facts rather than punctuating them.
 *
 * WHAT IT IS PART OF. Both places a pane header is drawn use it — the docked dock
 * header and the standalone torn-off window — so the two can never punctuate the same
 * pane differently. The pane's state affordance is NOT a segment: it follows the last
 * one directly, with no dot before it, and its caller renders it after this chain.
 *
 * IMPERSONAL: it holds no copy and knows nothing about what any segment says. The
 * words, and the accessible name for any segment whose bare text does not explain
 * itself, arrive from the consuming module.
 *
 * Key dependencies: `classnames`, the workstation hover-hint engine, the component
 * CSS module.
 */
import classnames from "classnames";
import { type CSSProperties, type HTMLAttributes, type ReactNode } from "react";
import { useDwellHint } from "@/components/dwellhint";
import styles from "@/components/paneSegments/index.module.scss";

/**
 * The character standing between two segments of a pane header's line.
 *
 * Exported so the surfaces that need the same chain as a FLAT string — a minified
 * pane's rail, the ghost that follows a dragged pane, a window title — punctuate it
 * identically instead of each choosing a character of its own.
 */
export const PANE_SEGMENT_SEPARATOR = "·";

/**
 * One fact in a pane header's line.
 */
export interface PaneHeaderSegment {
  /**
   * The words shown. An empty string is dropped, separator and all. Omitted for a
   * segment that carries a `node` instead.
   */
  text?: string;
  /**
   * A rendered thing standing in this segment's place — a chip saying which KIND of
   * subject the pane holds, and nothing else so far.
   *
   * IT IS A SEGMENT OF ITS OWN and not something tucked inside another, because that
   * is what lets the line drop it WHOLE when the room runs out. Riding inside the
   * name's segment, it could only be clipped along with the name, and half a chip
   * says nothing at all. Usually paired with `bare`, so it hugs the name it
   * qualifies with no dot between them.
   */
  node?: ReactNode;
  /**
   * What this segment IS, for a reader who cannot see the line it sits in. Supplied
   * for any segment whose bare text does not explain itself — a study identifier is
   * a run of digits and means nothing announced on its own — and used as the
   * segment's accessible name and its status-bar hover-hint. Omitted for a segment
   * that reads as itself, which then carries neither and is announced as its text.
   */
  label?: string;
  /**
   * Whether this segment joins the chain WITHOUT the dot that normally precedes it —
   * for something that qualifies the segment before it rather than standing as a fact
   * of its own. It also keeps full strength instead of the recession worn by the facts.
   */
  bare?: boolean;
  /**
   * A CSS colour for this segment's words alone (its separator keeps the line's colour), for a
   * fact the surface colours elsewhere too, e.g. a role a badge states in its own hue. Passed
   * through the `--paneSegmentTextColor` custom property; omitted keeps the line's colour.
   */
  color?: string;
}

/**
 * Joins segments into the same chain as a plain string.
 *
 * For the surfaces that cannot render markup — a rail's rotated label, a drag ghost,
 * a browser window title — so they read identically to the header they came from.
 *
 * @param segments - The header's segments; empty-texted ones are dropped.
 * @returns The ` · `-joined text, or an empty string when nothing survives.
 */
export const joinPaneSegments = (
  segments: readonly PaneHeaderSegment[],
): string =>
  segments
    .map(({ text }) => text)
    .filter((text): text is string => Boolean(text))
    .join(` ${PANE_SEGMENT_SEPARATOR} `);

/**
 * Props for {@link PaneSegments}.
 */
export interface PaneSegmentsProps extends HTMLAttributes<HTMLSpanElement> {
  /** The facts to state, in order. Empty-texted entries are dropped. */
  segments: readonly PaneHeaderSegment[];
}

/**
 * One segment, wired to the hover-hint engine when it carries a label.
 *
 * Split out so {@link useDwellHint} runs at a component top level rather than inside
 * the parent's map, which would call a hook a variable number of times.
 *
 * @param segment - {@link PaneHeaderSegment} to render.
 * @returns The segment element.
 */
const PaneSegment = ({ text, node, label, bare, color }: PaneHeaderSegment) => {
  const hintHandlers = useDwellHint(label);
  return (
    <span
      className={classnames(styles.segment, { [styles._bare]: bare })}
      style={
        color
          ? ({ "--paneSegmentTextColor": color } as CSSProperties)
          : undefined
      }
      aria-label={label}
      data-segment-node={node ? true : undefined}
      {...hintHandlers}
    >
      {node ?? (
        <span className={styles.text}>{text ? valueRuns(text) : text}</span>
      )}
    </span>
  );
};

/** A standalone number in a fact ("1/17", "12:40", "3.5"): a value, set in the mono face. */
const VALUE_PATTERN = /(\b\d[\d/:.,]*\b)/;

/**
 * Splits a fact into words and values, so its numbers read as values to scan while its words
 * stay in the text face.
 *
 * @param text - The fact.
 * @returns Runs in order: plain strings, and the values wrapped in `.mono`.
 */
export const valueRuns = (text: string) =>
  text.split(VALUE_PATTERN).map((run, index) =>
    index % 2 ? (
      <span key={index} className={"mono"}>
        {run}
      </span>
    ) : (
      run
    ),
  );

/**
 * Renders a pane header's line of text as a dot-separated chain.
 *
 * @param props - {@link PaneSegmentsProps}. Every other span attribute is forwarded to
 *   the chain's root, which is how a header attaches its own hover-hint handlers and
 *   its drag surface to the whole line.
 * @returns The chain element. Renders an empty chain rather than `null` when every
 *   segment is empty, so the header's own layout does not shift about; never throws.
 */
export const PaneSegments = ({
  segments,
  className,
  ...rest
}: PaneSegmentsProps) => {
  const shown = segments.filter(
    ({ text, node }) => Boolean(text) || Boolean(node),
  );
  return (
    <span className={classnames(styles.paneSegments, className)} {...rest}>
      {shown.map((segment, index) => (
        <PaneSegment key={`${segment.text ?? "node"}-${index}`} {...segment} />
      ))}
    </span>
  );
};

export default PaneSegments;
