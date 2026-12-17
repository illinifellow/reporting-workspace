"use client";
/**
 * @file SettingRow: one preference stated on the leading side, its control on the trailing side.
 *
 * The one place the shape of such a row is decided, so a settings screen is assembled from rows
 * rather than laid out element by element, and the explanation becomes a required part of a
 * setting rather than an afterthought.
 *
 * It is the same object as a form field and draws the same dotted leader between the question and
 * its answer; a setting is that object with a stored answer.
 *
 * The explanation is TIED to the control: the row owns the element carrying the description and
 * hands its generated id to the caller, which points the control at it with `aria-describedby`.
 * Hence the control arrives as a function of the id: the id is unknown before the row renders, and
 * cloning the caller's element to inject it would reach into markup the row does not own.
 *
 * The explanation is ONE string rendered as HTML, inline tags included, so a description needing a
 * link stays one translatable sentence in the consumer's `strings.yaml`.
 *
 * Settings-list extras: a small mark before the label for a value changed from its default, and a
 * fixed-width actions column after the control (faint at rest, raised on hover or focus), so the
 * controls of a list end on one vertical line.
 *
 * Impersonal: every string arrives as a prop, it knows nothing of the setting it carries, and every
 * visual deviation comes through `className`.
 */
import { Presence } from "@/components/presence";
import classnames from "classnames";
import {
  useId,
  type ComponentType,
  type CSSProperties,
  type ReactNode,
} from "react";
import styles from "@/components/settingRow/index.module.scss";

/** Where in a label its tag is drawn. */
const LABEL_TAG_PLACEHOLDER = "{tag}";

/** An inline glyph the row draws. */
type RowGlyph = ComponentType<{ className?: string; "aria-hidden"?: "true" }>;

/** Props of {@link SettingRow}. */
export interface SettingRowProps {
  /**
   * Short name of the setting, the row's heading, from the consumer's `strings.yaml`. An empty
   * string draws an empty heading line rather than collapsing the row, so a missing string shows.
   * `{tag}` marks where the tag stands.
   */
  label: string;
  /** Glyph drawn inline before the label, at the tag glyph's size; absent, none. */
  icon?: RowGlyph;
  /** The glyph's colour (any CSS colour or `var(...)`) as `--settingIconColor`; absent, the label's. */
  iconColor?: string;
  /** Short tag drawn in {@link SettingRowProps.tagColor} where the label holds `{tag}`, else after it. */
  tag?: string;
  /** The tag's colour as `--settingTagColor`; absent, the label's. */
  tagColor?: string;
  /** Glyph drawn before the tag's text, in the tag's colour; absent, none. */
  tagIcon?: RowGlyph;
  /**
   * The sentence under the label: what the setting is and what changes for the reader. ONE string
   * rendered as HTML (trusted: its only source is the shipped strings file). Empty, no element.
   */
  description: string;
  /** Block in the text column under the description (a picture, a readout); absent, none. */
  below?: ReactNode;
  /**
   * Renders the control from the id of the description's element, for `aria-describedby`. A
   * control ignoring the id still renders; it only loses the association.
   */
  children: (descriptionId: string) => ReactNode;
  /** Extra class on the root, for call-site layout. */
  className?: string;
  /**
   * Keeps the label on one line: it takes the row's free width and is cut with an ellipsis only
   * when even that is too narrow. For lists whose rows must stand at one height.
   */
  singleLine?: boolean;
  /** Draws the changed-value mark before the label, with this text as its name and tooltip. */
  mark?: string;
  /**
   * Secondary actions after the control, in a column of fixed width (`--settingRowActionsWidth`);
   * faint at rest, raised while the row is hovered or holds focus. Absent, no column.
   */
  actions?: ReactNode;
}

/**
 * Renders one setting as a labelled, explained row with its control. It never reads or writes the
 * setting and never returns `null`; a row with empty strings is still a row.
 *
 * @param props - {@link SettingRowProps}.
 * @returns The row: label and description leading, the `aria-hidden` dotted guide between, the
 *   caller's control (and the actions column) trailing.
 */
export const SettingRow = ({
  label,
  icon: Icon,
  iconColor,
  tag,
  tagColor,
  tagIcon: TagIcon,
  description,
  below,
  children,
  className,
  singleLine = false,
  mark,
  actions,
}: SettingRowProps) => {
  /** Id of the description element the control is described by. */
  const descriptionId = useId();
  const hasTag = Boolean(tag || TagIcon);
  // The tag stands where the label says `{tag}`, or a space after the label.
  const [labelBefore, labelAfter = ""] = label.includes(LABEL_TAG_PLACEHOLDER)
    ? label.split(LABEL_TAG_PLACEHOLDER)
    : [`${label} `];
  return (
    <div
      className={classnames(styles.settingRow, className)}
      data-single-line={singleLine}
    >
      <div className={styles.text}>
        <span className={styles.label}>
          <Presence<HTMLSpanElement, typeof mark> value={mark}>
            {({ ref, exitProps }, shownMark) => (
              <span
                ref={ref}
                {...exitProps}
                className={styles.modified}
                data-hint={shownMark}
                aria-label={shownMark}
              />
            )}
          </Presence>
          {Icon ? (
            <span
              className={styles.icon}
              style={
                iconColor
                  ? ({ "--settingIconColor": iconColor } as CSSProperties)
                  : undefined
              }
            >
              <Icon className={styles.tagIcon} aria-hidden={"true"} />
            </span>
          ) : null}
          {hasTag ? (
            <>
              {labelBefore}
              <span
                className={styles.tag}
                style={
                  tagColor
                    ? ({ "--settingTagColor": tagColor } as CSSProperties)
                    : undefined
                }
              >
                {TagIcon && (
                  <TagIcon className={styles.tagIcon} aria-hidden={"true"} />
                )}
                {tag}
              </span>
              {labelAfter}
            </>
          ) : (
            label
          )}
        </span>
        {/* A label that says it all carries no second line: an empty sentence element would leave
            a blank line and stand the row taller than its neighbours. The id still goes to the
            control, which then describes itself by an absent element. */}
        {description ? (
          <span
            className={styles.description}
            id={descriptionId}
            dangerouslySetInnerHTML={{ __html: description }}
          />
        ) : null}
        {below ? <span className={styles.below}>{below}</span> : null}
      </div>
      {/* Always drawn: a readout row is still a label on one side and its answer far across a wide
          window, and the eye needs carrying across either way. */}
      <i className={styles.guide} aria-hidden={true} />
      <div className={styles.control}>{children(descriptionId)}</div>
      {actions === undefined ? null : (
        <div className={styles.actions}>{actions}</div>
      )}
    </div>
  );
};

export default SettingRow;
