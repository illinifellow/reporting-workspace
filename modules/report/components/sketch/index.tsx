/**
 * @file report/sketch — the report pane while its report loads, drawn as the pane it becomes: the
 * formatting toolbar (one square per configured command, groups split by a rule, the pinned group
 * at the end), the text across the pane's full width in the template's rhythm (a heading bar and
 * its lines per section), and the footer (the helpers' squares, the Sign button's shape).
 */
import { Fragment } from "react";
import { Skeleton } from "@/components/skeleton";
import { REPORT_CONFIG } from "@/modules/report/config";
import { FOOTER_HELPERS } from "@/modules/report/components/footer";
import styles from "@/modules/report/components/sketch/index.module.scss";

/** Props of {@link ReportSketch}. */
export interface ReportSketchProps {
  /** Accessible name of the loading region. */
  label: string;
}

/**
 * @param props - {@link ReportSketchProps}.
 * @returns The toolbar and text sketch (the footer is {@link ReportFooterSketch}).
 */
export const ReportSketch = ({ label }: ReportSketchProps) => (
  <div className={styles.sketch} aria-label={label} aria-busy={"true"}>
    <div className={styles.toolbar}>
      {REPORT_CONFIG.toolbar.map((group, index) => (
        <Fragment key={group.commands.join()}>
          {index > 0 && !group.pinned ? (
            <span className={styles.divider} />
          ) : null}
          <span
            className={styles.group}
            data-pinned={group.pinned || undefined}
          >
            {group.commands.map((id) => (
              <Skeleton key={id} shape={"square"} />
            ))}
          </span>
        </Fragment>
      ))}
    </div>
    <div className={styles.text}>
      {REPORT_CONFIG.sketchSections.map((lines, section) => (
        <div key={section} className={styles.section}>
          <Skeleton shape={"bar"} className={styles.heading} />
          {Array.from({ length: lines }, (_, line) => (
            <Skeleton
              key={line}
              shape={"bar"}
              className={styles.line}
              width={line === lines - 1 ? "62%" : undefined}
            />
          ))}
        </div>
      ))}
    </div>
  </div>
);

/** @returns The footer sketch: the helpers' squares on the left, the Sign button on the right. */
export const ReportFooterSketch = () => (
  <div className={styles.footer} aria-hidden={"true"}>
    <span className={styles.group}>
      {FOOTER_HELPERS.map((id) => (
        <Skeleton key={id} shape={"square"} />
      ))}
    </span>
    <span className={styles.sign}>
      <Skeleton shape={"square"} className={styles.signGlyph} />
      <Skeleton shape={"label"} className={styles.signLabel} />
    </span>
  </div>
);

export default ReportSketch;
