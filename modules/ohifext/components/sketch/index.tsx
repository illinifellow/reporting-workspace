/**
 * The viewer pane's loading sketch: the shape of the embedded OHIF viewer, drawn over the pane from
 * the moment it opens until the viewer's first hanging is on screen, then faded out.
 *
 * Element for element it follows the viewer as it lands: the series panel (its tab row, its filter
 * row and one block per study of the pane, each a header and a two-column grid of series cards), the
 * image area divided into the reader's remembered layout, and the collapsed tool rail at the right
 * edge. Filled shapes only (`components/skeleton`), breathing, inert and hidden from assistive
 * technology, while covering the viewer that loads beneath it.
 */
import type { CSSProperties } from "react";
import { Skeleton } from "@/components/skeleton";
import { OHIFEXT_CONFIG } from "@/modules/ohifext/config";
import styles from "@/modules/ohifext/components/sketch/index.module.scss";

/**
 * How many series cards each study is sketched with. The case carries no series count before the
 * viewer reads the study; four fill two rows of the panel's two-column grid.
 */
export const SERIES_SKETCH_COUNT = 4;

/**
 * The viewer toolbar's icon buttons after its "Add key image" text button, as the groups it draws
 * them in (the measure tool with its menu caret, the tools, the overflow caret).
 */
export const TOOLBAR_SKETCH_GROUPS: readonly number[] = [1, 9, 1];

/** Inputs of {@link sketchShapeOf}. */
export interface ViewerSketchInput {
  /** Studies the pane's panel will list (target and priors); below one reads as one. */
  studies: number;
  /** Viewport rows of the remembered layout; below one reads as one. */
  rows: number;
  /** Viewport columns of the remembered layout; below one reads as one. */
  columns: number;
}

/** What {@link ViewerSketch} draws. */
export interface ViewerSketchShape {
  /** Series cards per study block, one entry per study, in panel order. */
  studies: number[];
  /** Viewport rows, at least one. */
  rows: number;
  /** Viewport columns, at least one. */
  columns: number;
  /** Viewport boxes: rows × columns. */
  viewports: number;
}

/** A count as a whole number of at least one; `NaN` and fractions below one read as one. */
const atLeastOne = (value: number) =>
  Number.isFinite(value) ? Math.max(1, Math.floor(value)) : 1;

/**
 * The sketch's shape from what the pane knows before the viewer paints.
 *
 * @param input - {@link ViewerSketchInput}.
 * @returns One study block per study with {@link SERIES_SKETCH_COUNT} cards each, and the
 *   viewport grid; every count at least one. Never throws.
 */
export const sketchShapeOf = ({
  studies,
  rows,
  columns,
}: ViewerSketchInput): ViewerSketchShape => {
  const gridRows = atLeastOne(rows);
  const gridColumns = atLeastOne(columns);
  return {
    studies: Array.from(
      { length: atLeastOne(studies) },
      () => SERIES_SKETCH_COUNT,
    ),
    rows: gridRows,
    columns: gridColumns,
    viewports: gridRows * gridColumns,
  };
};

/** Props of {@link ViewerSketch}. */
export interface ViewerSketchProps extends ViewerSketchInput {
  /** Whether the viewer beneath is ready: the sketch fades out and stops taking presses. */
  revealed: boolean;
  /** Whether the viewer's series panel is closed (a narrow viewer): drawn as its slim strip. */
  panelClosed?: boolean;
  /** Extra class from the host, for its layout. */
  className?: string;
}

/**
 * One series card: the preview, its description and its metrics line.
 *
 * @returns The card sketch.
 */
const SeriesSketch = () => (
  <span className={styles.card}>
    <Skeleton shape={"plate"} className={styles.preview} />
    <Skeleton shape={"bar"} width={"70%"} />
    <Skeleton shape={"bar"} width={"40%"} />
  </span>
);

/**
 * One study of the panel: its header (date, description, modality) and its series grid.
 *
 * @param props.series - Series cards to draw.
 * @returns The study sketch.
 */
const StudySketch = ({ series }: { series: number }) => (
  <span className={styles.study}>
    <span className={styles.studyHead}>
      <span className={styles.studyLines}>
        <Skeleton shape={"bar"} width={"38%"} />
        <Skeleton shape={"bar"} width={"82%"} />
      </span>
      <Skeleton shape={"chip"} className={styles.modality} />
    </span>
    <span className={styles.cards}>
      {Array.from({ length: series }, (_unused, index) => (
        <SeriesSketch key={index} />
      ))}
    </span>
  </span>
);

/**
 * Draws the shape of the viewer while it loads.
 *
 * @param props - {@link ViewerSketchProps}.
 * @returns The sketch; `data-revealed` is set once the viewer is ready.
 */
export const ViewerSketch = ({
  studies,
  rows,
  columns,
  revealed,
  panelClosed = false,
  className,
}: ViewerSketchProps) => {
  const shape = sketchShapeOf({ studies, rows, columns });
  return (
    <div
      className={[styles.sketch, className].filter(Boolean).join(" ")}
      aria-hidden={"true"}
      data-viewer-sketch={""}
      data-revealed={revealed ? "" : undefined}
      data-panel-closed={panelClosed ? "" : undefined}
    >
      <div className={styles.toolbar}>
        <span className={styles.textButton}>
          <Skeleton shape={"square"} className={styles.textGlyph} />
          <Skeleton shape={"label"} className={styles.textLabel} />
        </span>
        {TOOLBAR_SKETCH_GROUPS.map((count, group) => (
          <span key={group} className={styles.toolbarGroup}>
            {Array.from({ length: count }, (_unused, index) => (
              <Skeleton key={index} shape={"square"} />
            ))}
          </span>
        ))}
      </div>
      <div className={styles.body}>
        <div className={styles.panel}>
          <span className={styles.tabs}>
            <Skeleton shape={"bar"} width={"5rem"} />
            <Skeleton shape={"chip"} className={styles.glyph} />
          </span>
          <span className={styles.filters}>
            <Skeleton shape={"chip"} className={styles.glyph} />
            <Skeleton shape={"chip"} className={styles.glyph} />
            <Skeleton shape={"chip"} className={styles.glyph} />
          </span>
          <span className={styles.studies}>
            {shape.studies.map((series, index) => (
              <StudySketch key={index} series={series} />
            ))}
          </span>
        </div>
        <div
          className={styles.grid}
          style={
            {
              "--sketchRows": shape.rows,
              "--sketchColumns": shape.columns,
            } as CSSProperties
          }
        >
          {Array.from({ length: shape.viewports }, (_unused, index) => (
            <Skeleton key={index} shape={"plate"} className={styles.viewport} />
          ))}
        </div>
        <div className={styles.rail}>
          {Array.from(
            { length: OHIFEXT_CONFIG.sketch.railGlyphs },
            (_unused, index) => (
              <Skeleton key={index} shape={"chip"} className={styles.glyph} />
            ),
          )}
        </div>
      </div>
    </div>
  );
};

export default ViewerSketch;
