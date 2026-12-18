/**
 * @file report/sketch — the report pane while its report loads, drawn as the pane it becomes: the
 * formatting toolbar (one square per configured command, groups split by a rule, the pinned group
 * at the end, folding into an overflow mark exactly as the real toolbar folds at the same width),
 * the text across the pane's full width in the template's rhythm (a heading bar and
 * its lines per section), and the footer (the helpers' squares, the Sign button's shape).
 */
import classnames from "classnames";
import FoldingBar, { type BarControl } from "@/components/foldbar";
import { Skeleton } from "@/components/skeleton";
import { REPORT_CONFIG } from "@/modules/report/config";
import { FOOTER_HELPERS } from "@/modules/report/components/footer";
import fieldStyles from "@/components/field/index.module.scss";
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
    <FoldingBar
      className={styles.toolbar}
      menuLabel={label}
      menuHint={label}
      menuMark={<Skeleton shape={"square"} />}
      controls={REPORT_CONFIG.toolbar.map(
        ({ commands, foldRank, pinned }): BarControl => {
          const id = commands.join();
          const node = (
            <>
              {!pinned && <span className={styles.divider} />}
              {commands.map((command) => (
                <Skeleton key={command} shape={"square"} />
              ))}
            </>
          );
          return pinned
            ? { id, node, pinned }
            : { id, node, foldRank: foldRank ?? 0, menuEntries: [] };
        },
      )}
    />
    {/* The multi-line field's own tokens give the column the copy button's end gutter. */}
    <div
      className={classnames(
        fieldStyles.field,
        fieldStyles._textarea,
        styles.text,
      )}
    >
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

/** @returns The footer sketch: the helpers' squares on the left, the Sign button's plate on the right. */
export const ReportFooterSketch = () => (
  <div className={styles.footer} aria-hidden={"true"}>
    <span className={styles.group}>
      {FOOTER_HELPERS.map((id) => (
        <Skeleton key={id} shape={"square"} />
      ))}
    </span>
    <Skeleton shape={"plate"} className={styles.sign} />
  </div>
);

export default ReportSketch;
