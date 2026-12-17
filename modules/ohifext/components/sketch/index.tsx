/**
 * The viewer pane's loading sketch: the shape of the embedded OHIF viewer, drawn over the pane from
 * the moment it opens until the viewer's first hanging is on screen, then faded out.
 *
 * Element for element it follows the viewer as it lands at the pane's width: the toolbar ("Add key
 * image", the view toggles while a prior can be compared, the configured tools, and the fold mark
 * taking what the row has no width for), the series panel (its header row and one block per study,
 * each a header and the series grid at the panel's width; absent while a narrow viewer keeps it
 * closed), the image area divided into the grid the viewer will hang, and the collapsed right
 * panel's rail. Filled shapes only (`components/skeleton`), breathing, inert and hidden from
 * assistive technology, while covering the viewer that loads beneath it.
 */
import { useLayoutEffect, useRef, useState, type CSSProperties } from "react";
import { Skeleton } from "@/components/skeleton";
import { OHIFEXT_CONFIG } from "@/modules/ohifext/config";
import styles from "@/modules/ohifext/components/sketch/index.module.scss";

/**
 * How many series cards each study is sketched with. The case carries no series count before the
 * viewer reads the study; four fill two rows of the series grid at the panel's opening width.
 */
export const SERIES_SKETCH_COUNT = 4;

/** The view toggles the toolbar adds after "Add key image" while a prior can be compared. */
export const VIEW_TOGGLE_COUNT = Object.keys(OHIFEXT_CONFIG.viewTools).length;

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
  /** Whether the viewer's series panel is closed (a narrow viewer): nothing is drawn for it. */
  panelClosed?: boolean;
  /** Whether a prior can be compared: the view toggles stand after "Add key image". */
  comparable?: boolean;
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
    <span className={styles.label}>
      <Skeleton shape={"bar"} width={"70%"} />
    </span>
    <span className={styles.label}>
      <Skeleton shape={"bar"} width={"40%"} />
    </span>
  </span>
);

/**
 * One study of the panel: its header (tag, accession and date; description) and its series grid.
 * With a tag (two or more studies) the panel's opening width has no room for the date beside the
 * accession, so the date bar takes a line of its own at the trailing end, as the viewer wraps it.
 *
 * @param props.series - Series cards to draw.
 * @returns The study sketch.
 */
const StudySketch = ({ series }: { series: number }) => (
  <span className={styles.study}>
    <span className={styles.studyHead}>
      <span className={styles.studyLines}>
        <Skeleton shape={"bar"} width={"38%"} />
        <Skeleton shape={"bar"} width={"34%"} className={styles.date} />
        <Skeleton shape={"bar"} width={"82%"} />
      </span>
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
  comparable = false,
  className,
}: ViewerSketchProps) => {
  const shape = sketchShapeOf({ studies, rows, columns });
  const tools = [
    ...Array.from(
      { length: comparable ? VIEW_TOGGLE_COUNT : 0 },
      () => "icon" as const,
    ),
    ...OHIFEXT_CONFIG.sketch.tools,
  ];
  // THE ROW FOLDS WHERE THE VIEWER'S DOES. The viewer's toolbar keeps every button whole and moves
  // the ones its row has no width for into a three-dot menu at the trailing end; the sketch measures
  // its own row (whose shapes are the buttons' sizes) against the same width and folds alike.
  const toolbarRef = useRef<HTMLDivElement>(null);
  const [folded, setFolded] = useState(false);
  useLayoutEffect(() => {
    const toolbar = toolbarRef.current;
    const row = toolbar?.firstElementChild;
    if (!toolbar || !(row instanceof HTMLElement)) return;
    const measure = () => {
      const toolbarStyle = getComputedStyle(toolbar);
      const room =
        toolbar.clientWidth -
        parseFloat(toolbarStyle.paddingLeft) -
        parseFloat(toolbarStyle.paddingRight);
      const items = [...row.children] as HTMLElement[];
      const gap = parseFloat(getComputedStyle(row).columnGap) || 0;
      const needed =
        items.reduce((sum, item) => sum + item.offsetWidth, 0) +
        gap * Math.max(0, items.length - 1);
      setFolded(needed > room);
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(toolbar);
    return () => observer.disconnect();
  }, [tools.length]);
  return (
    <div
      className={[styles.sketch, className].filter(Boolean).join(" ")}
      aria-hidden={"true"}
      data-viewer-sketch={""}
      data-revealed={revealed ? "" : undefined}
      data-panel-closed={panelClosed ? "" : undefined}
      data-folded={folded ? "" : undefined}
    >
      <div ref={toolbarRef} className={styles.toolbar}>
        <span className={styles.row}>
          <span className={styles.textButton}>
            <Skeleton shape={"square"} className={styles.textGlyph} />
            <Skeleton shape={"label"} className={styles.textLabel} />
          </span>
          {tools.map((tool, index) =>
            tool === "menu" ? (
              <span key={index} className={styles.menuTool}>
                <Skeleton shape={"square"} />
                <span className={styles.caret}>
                  <Skeleton shape={"bar"} className={styles.divider} />
                  <Skeleton shape={"bar"} className={styles.chevron} />
                </span>
              </span>
            ) : (
              <Skeleton key={index} shape={"square"} />
            ),
          )}
        </span>
        <Skeleton shape={"square"} className={styles.fold} />
      </div>
      <div className={styles.body}>
        {!panelClosed && (
          <div
            className={styles.panel}
            data-timeline={shape.studies.length > 1 ? "" : undefined}
          >
            <span className={styles.header}>
              <Skeleton shape={"chip"} className={styles.glyph} />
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
        )}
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
