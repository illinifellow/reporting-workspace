"use client";
/**
 * @file FieldLine: a named value with its explanation on the leading side, its control on the
 * trailing side and a dotted leader between them (the same `--lineColor` line a form draws). The
 * row owns the explanation's element and hands its id to the control for `aria-describedby`; the
 * explanation is trusted copy rendered as HTML, so it may carry a link. Every word arrives as a
 * prop; deviations come through `className`.
 */
import classnames from "classnames";
import {
  useId,
  type ComponentType,
  type CSSProperties,
  type ReactNode,
} from "react";
import styles from "@/components/fieldline/index.module.scss";

/** Marks the badge's place inside `name`. */
const BADGE_SLOT = "{tag}";

/** An inline glyph the row can draw. */
type Glyph = ComponentType<{ className?: string; "aria-hidden"?: "true" }>;

/** Props of {@link FieldLine}. */
export interface FieldLineProps {
  /** Heading of the line; `{tag}` marks where the badge stands (else it follows the name). */
  name: string;
  /** Glyph before the name; absent: none. */
  glyph?: Glyph;
  /** Glyph colour (`--fieldlineGlyphColor`); absent: the secondary text colour. */
  glyphColor?: string;
  /** Badge text inside the name; absent: none. */
  badge?: string;
  /** Badge colour (`--fieldlineBadgeColor`); absent: the accent. */
  badgeColor?: string;
  /** Glyph before the badge text, in its colour; absent: none. */
  badgeGlyph?: Glyph;
  /** Sentence under the name, trusted HTML; empty: no element, so the line keeps one height. */
  explanation: string;
  /** Block under the explanation (a picture, a readout, an editor); absent: none. */
  under?: ReactNode;
  /** Draws the control from the explanation's element id. */
  children: (explanationId: string) => ReactNode;
  /** Extra class on the root. */
  className?: string;
  /** Keeps the name on one line, cut with an ellipsis, so a list's lines share one height. */
  oneLine?: boolean;
  /** Draws a small mark before the name, with this text as its tooltip; absent: none. */
  mark?: string;
  /**
   * Secondary actions after the control, in a column of fixed width (`--fieldlineActionsWidth`) so
   * the controls of a list end on one line; faint at rest, raised while the line is hovered or
   * holds the focus. Absent: no column.
   */
  actions?: ReactNode;
}

/**
 * @param props - {@link FieldLineProps}.
 * @returns The line; never `null`, even for empty strings. The leader is `aria-hidden`.
 */
export const FieldLine = ({
  name,
  glyph: NameGlyph,
  glyphColor,
  badge,
  badgeColor,
  badgeGlyph: BadgeGlyph,
  explanation,
  under,
  children,
  className,
  oneLine = false,
  mark,
  actions,
}: FieldLineProps) => {
  const explanationId = useId();
  const withBadge = Boolean(badge || BadgeGlyph);
  const [nameHead, nameTail = ""] = name.includes(BADGE_SLOT)
    ? name.split(BADGE_SLOT)
    : [`${name} `];
  return (
    <div
      className={classnames(styles.fieldline, className)}
      data-one-line={oneLine}
    >
      <div className={styles.copy}>
        <span className={styles.name}>
          {mark ? (
            <span className={styles.modified} title={mark} aria-label={mark} />
          ) : null}
          {NameGlyph ? (
            <span
              className={styles.glyph}
              style={
                glyphColor
                  ? ({ "--fieldlineGlyphColor": glyphColor } as CSSProperties)
                  : undefined
              }
            >
              <NameGlyph className={styles.mark} aria-hidden={"true"} />
            </span>
          ) : null}
          {withBadge ? (
            <>
              {nameHead}
              <span
                className={styles.badge}
                style={
                  badgeColor
                    ? ({ "--fieldlineBadgeColor": badgeColor } as CSSProperties)
                    : undefined
                }
              >
                {BadgeGlyph && (
                  <BadgeGlyph className={styles.mark} aria-hidden={"true"} />
                )}
                {badge}
              </span>
              {nameTail}
            </>
          ) : (
            name
          )}
        </span>
        {explanation ? (
          <span
            className={styles.explanation}
            id={explanationId}
            dangerouslySetInnerHTML={{ __html: explanation }}
          />
        ) : null}
        {under ? <span className={styles.under}>{under}</span> : null}
      </div>
      <i className={styles.leader} aria-hidden={true} />
      <div className={styles.control}>{children(explanationId)}</div>
      {actions === undefined ? null : (
        <div className={styles.actions}>{actions}</div>
      )}
    </div>
  );
};

export default FieldLine;
