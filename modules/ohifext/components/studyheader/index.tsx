/**
 * A study's row in a series panel: a disclosure caret, an optional tag (the shared chip), the study's identifier and
 * its date on one line, its description on the next.
 *
 * Drawn inside the panel's own disclosure button, which owns the open state; the caret turns with
 * the button's `data-state`. Impersonal: every word arrives through props.
 */
import classnames from "classnames";
import { Chip } from "@/components/chip";
import styles from "@/modules/ohifext/components/studyheader/index.module.scss";

/** A tag before the identifier. */
export interface StudyHeaderTag {
  label: string;
  /** `primary` or `secondary` tone. */
  tone: "primary" | "secondary";
}

/** Props of {@link StudyHeader}. */
export interface StudyHeaderProps {
  /** Shown before the identifier; none when absent. */
  tag?: StudyHeaderTag;
  /** The study's identifier (an accession number); shortened with an ellipsis when it does not fit. */
  identifier: string;
  /** Already formatted; held at the row's right edge. */
  date: string;
  /** Second line; shortened with an ellipsis. */
  description: string;
}

/** Caret glyph, pointing right while closed. */
const CARET_PATH =
  "M294.1 256L167 129c-9.4-9.4-9.4-24.6 0-33.9s24.6-9.3 34 0L345 239c9.1 9.1 9.3 23.7.7 33.1L201.1 417c-4.7 4.7-10.9 7-17 7s-12.3-2.3-17-7c-9.4-9.4-9.4-24.6 0-33.9l127-127.1z";

/**
 * @param props - See {@link StudyHeaderProps}.
 * @returns The two lines of the row.
 */
export const StudyHeader = ({
  tag,
  identifier,
  date,
  description,
}: StudyHeaderProps) => (
  <div className={styles.studyheader}>
    <div className={styles.identity}>
      <svg
        className={styles.caret}
        viewBox={"0 0 512 512"}
        fill={"currentColor"}
        aria-hidden={"true"}
        focusable={"false"}
      >
        <path d={CARET_PATH} />
      </svg>
      {tag && (
        <Chip
          className={classnames(styles.tag, {
            [styles._primary]: tag.tone === "primary",
          })}
        >
          {tag.label}
        </Chip>
      )}
      <span className={styles.identifier}>{identifier}</span>
      <span className={styles.date}>{date}</span>
    </div>
    <div className={styles.description} data-hint={description}>
      {description}
    </div>
  </div>
);
