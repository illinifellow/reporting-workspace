"use client";
/**
 * @file Setting row — one preference stated on the left, its control on the right.
 *
 * Part of the shared component library, and the one place the shape of such a row is
 * decided, so a settings screen is assembled from rows rather than hand-laid element by
 * element. Naming the row once fixes the geometry and makes the explanation a required part
 * of a setting rather than an afterthought.
 *
 * IT IS THE SAME OBJECT AS A FORM FIELD and draws the same line: a structured form
 * states a question on the left and its answer on the right joined by a dotted leader, and
 * a setting is that object with a stored answer, so it takes the leader from the same
 * product token (`--lineColor`). A row whose trailing side is a readout turns it off,
 * because nothing over there is an answer.
 *
 * THE EXPLANATION IS TIED TO THE CONTROL, not merely printed near it: the row owns the
 * element carrying the description and hands its generated id to the caller, which points
 * the control at it with `aria-describedby`. That is why the control arrives as a function
 * of the id — the id cannot be known before the row renders, and cloning the caller's
 * element to inject it would reach into markup this component does not own.
 *
 * THE EXPLANATION IS ONE STRING, RENDERED AS HTML, inline tags included, so a description
 * needing a link stays one translatable sentence in one shipped `strings.yaml` instead of
 * being assembled as markup at the call site.
 *
 * Impersonal by construction: both strings arrive as props, it knows nothing about which
 * setting it carries, and every visual deviation comes through `className`.
 */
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

/**
 * Props for {@link SettingRow}.
 */
export interface SettingRowProps {
  /**
   * Short name of the setting, shown first and read as the row's heading. Required,
   * and supplied by the consuming module from its own `strings.yaml` — this row owns
   * no copy. An empty string renders an empty heading line rather than collapsing the
   * row, so a missing string is visible instead of silent. `{tag}` marks where the tag stands.
   */
  label: string;
  /** A glyph component drawn inline before the label's text, at the tag glyph's size; absent: none. */
  icon?: ComponentType<{ className?: string; "aria-hidden"?: "true" }>;
  /** The glyph's colour, any CSS colour or `var(...)`, as `--settingIconColor`; absent: the label's. */
  iconColor?: string;
  /**
   * A short tag drawn in {@link SettingRowProps.tagColor} where the label holds `{tag}`, or after
   * the label; absent: none.
   */
  tag?: string;
  /** The tag's colour, any CSS colour or `var(...)`, as `--settingTagColor`; absent: the label's. */
  tagColor?: string;
  /** A glyph drawn after the label, before the tag's text, in the tag's colour; absent: none. */
  tagIcon?: ComponentType<{ className?: string; "aria-hidden"?: "true" }>;
  /**
   * The sentence under the label: what the setting is and what changes for the reader.
   * ONE string, supplied by the consuming module from its own `strings.yaml`, and
   * rendered as HTML — so a row whose setting names a technique can carry an `<a>` to
   * what that technique IS without the explanation being split into markup at the call
   * site. Trusted by construction: the only source is the shipped strings file.
   * An empty string renders no sentence element at all.
   */
  description: string;
  /**
   * Optional block drawn in the text column under the description — a picture or a
   * readout that belongs to the explanation rather than to the control.
   */
  below?: ReactNode;
  /**
   * Renders the control, receiving the id of the element carrying
   * {@link SettingRowProps.description}. Required. The control is expected to point at
   * it with `aria-describedby`; a control that ignores the id still renders, it simply
   * forfeits the association. May return any node — a button, a checkbox, a message
   * that has replaced a spent action.
   */
  children: (descriptionId: string) => ReactNode;
  /**
   * Optional extra class merged onto the row's root, for call-site layout such as the
   * separator a surrounding section draws between consecutive rows. Absent means the
   * module's own class alone.
   */
  className?: string;
  /**
   * Keeps the label on one line: it takes the row's free width and is cut with an ellipsis only
   * when even that is too narrow. For lists whose rows must all stand at one height.
   */
  singleLine?: boolean;
}

/**
 * Renders one setting as a labelled, explained row with its control.
 *
 * The row never reads or writes the setting: it lays out what the caller gives it and
 * generates the description id. Nothing here throws, and it never returns `null` — a
 * row asked for with empty strings is still a row.
 *
 * @param props - See {@link SettingRowProps}.
 * @returns The row element: the label and description on the leading side, the dotted guide
 *   between, and the caller's control on the trailing side. The description is written as
 *   HTML, so inline tags in the string render. The guide is `aria-hidden` — it is the space
 *   between a question and its answer, and a screen reader is given the association by
 *   `aria-describedby` instead.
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
}: SettingRowProps) => {
  /** Identifies the description element so the control can be described by it. */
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
        {/* A ROW WHOSE LABEL SAYS IT ALL CARRIES NO SECOND LINE. An empty description still
            rendered its element, which left a blank line under the label and pushed the row
            taller than its neighbours — and the point of dropping the sentence was that
            there was nothing left worth saying. The id is still handed to the control,
            which simply describes itself by an element that is not there. */}
        {description ? (
          <span
            className={styles.description}
            id={descriptionId}
            dangerouslySetInnerHTML={{ __html: description }}
          />
        ) : null}
        {below ? <span className={styles.below}>{below}</span> : null}
      </div>
      {/* ALWAYS DRAWN, with no prop to turn it off. A readout row is the same object as
          every other row here: a label on one side, its answer on the other, far apart
          across a wide window. Whether the answer is something the reader can change makes
          no difference to needing the eye carried across to it. */}
      <i className={styles.guide} aria-hidden={true} />
      <div className={styles.control}>{children(descriptionId)}</div>
    </div>
  );
};

export default SettingRow;
