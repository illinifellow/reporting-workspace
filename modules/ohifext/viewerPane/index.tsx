/**
 * The body of a viewer pane: the embedded OHIF viewer on the studies the pane shows (`panes.ts`),
 * its instance id being the pane id, with OHIF's own toolbar ("Add key image" among its buttons). The `viewer.*` commands reach the viewer of the last focus through chords, the
 * palette and voice; a press anywhere in the pane makes this pane's viewer that viewer first. `useViewerPanes` gives the page every viewer pane of
 * the open case with its body and its title fact.
 */
import {
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type ReactNode,
} from "react";
import { LuImage, LuTriangleAlert } from "react-icons/lu";
import { EmptyState } from "@/components/emptyState";
import { selectOpenCaseId } from "@/modules/case/selectors";
import { useDockResizing } from "@/modules/dock/resizing";
import { ViewerSketch } from "@/modules/ohifext/components/sketch";
import { OHIFEXT_CONFIG } from "@/modules/ohifext/config";
import { findInstance } from "@/modules/ohifext/instances";
import { formatUiString, useStrings } from "@/modules/i18n";
import {
  gridOfPane,
  studiesOfPane,
  viewerPanesOf,
} from "@/modules/ohifext/panes";
import { viewerActions } from "@/modules/ohifext/reducer";
import {
  selectActiveImage,
  selectViewerSettled,
  selectViewerStudies,
} from "@/modules/ohifext/selectors";
import { resolveViewerPaneStrings } from "@/modules/ohifext/strings";
import { selectPreferences } from "@/modules/settings/selectors";
import { Viewer } from "@/modules/viewer";
import { selectCases } from "@/modules/worklist/selectors";
import { WORKSTATION_CONFIG } from "@/modules/workstation/config";
import { priorPositionOf, type PaneId } from "@/modules/workstation/panes";
import styles from "@/modules/ohifext/viewerPane/index.module.scss";
import { useAppDispatch, useAppSelector } from "@/store/hooks";
import { formatDateTime } from "@/modules/datetime";

/**
 * The narrowest the viewer is laid out at: the open viewer pane's minimum width (workstation config).
 * Folded to a strip, the pane clips the viewer instead of squeezing it: OHIF's side panels worked
 * their sizes out of a width narrower than their own rails and came back with the images squeezed
 * to a sliver.
 */
const VIEWER_MIN_WIDTH = (() => {
  const entry = WORKSTATION_CONFIG.panes.find(({ id }) => id === "viewer");
  if (!entry)
    throw new Error(
      "modules/workstation/config.yaml has no `viewer` pane, so the viewer has no minimum width",
    );
  return entry.min;
})();

/** The study date as a title shows it: `12 Mar 2024`. */
const formatStudyDate = (isoDate: string) =>
  formatDateTime(isoDate, "studyDate");

/**
 * One viewer pane.
 *
 * While the case's studies are read and until the viewer has drawn its hanging, the viewer's
 * sketch covers the stage, shaped by the studies the pane will list (from the worklist's prior
 * count until the studies arrive) and the reader's layout for this pane.
 *
 * @param props.pane - The pane: `viewer` or a prior viewer pane.
 * @returns The toolbar and the viewer, or the state the pane waits in.
 */
export const ViewerPane = ({ pane }: { pane: PaneId }) => {
  const dispatch = useAppDispatch();
  const strings = useStrings(resolveViewerPaneStrings);
  const studies = useAppSelector(selectViewerStudies);
  const request = useAppSelector((state) => state.viewer.requests.case);
  const viewerPreferences = useAppSelector(selectPreferences).viewer;
  const multiviewer = viewerPreferences.multiviewer;
  const settled = useAppSelector((state) => selectViewerSettled(state, pane));
  const openCaseId = useAppSelector(selectOpenCaseId);
  const priorsCount = useAppSelector(
    (state) =>
      selectCases(state).find((item) => item.id === openCaseId)?.priorsCount ??
      0,
  );
  const studyUids = useMemo(
    () => studiesOfPane(pane, studies, multiviewer),
    [pane, studies, multiviewer],
  );
  const grid = gridOfPane(pane, viewerPreferences);
  // THE VIEWER HOLDS ITS SIZE WHILE A SEAM IS DRAGGED. Laying OHIF out again (its panels and
  // every viewport's canvas) on each frame of the drag cost most of the drag's time; it keeps the
  // size it had when the gesture began, clipped by the stage, and takes the new one on release.
  const resizing = useDockResizing();
  const stageRef = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const stage = stageRef.current;
    if (!stage || !resizing) return;
    const { width, height } = stage.getBoundingClientRect();
    stage.style.setProperty("--viewerHeldWidth", `${width}px`);
    stage.style.setProperty("--viewerHeldHeight", `${height}px`);
  }, [resizing]);
  // A NARROW VIEWER CLOSES ITS SERIES PANEL. OHIF keeps the panel at its own width, so in a narrow
  // pane the images got what was left (a sliver); below the configured width the panel closes and
  // above it opens again, told to the instance only when the side of the threshold changes.
  const [narrow, setNarrow] = useState(false);
  useEffect(() => {
    const stage = stageRef.current;
    if (!stage) return;
    const observer = new ResizeObserver(([entry]) => {
      // Folded to a strip: the viewer keeps its layout under the strip.
      if (entry.contentRect.width < VIEWER_MIN_WIDTH) return;
      setNarrow(
        entry.contentRect.width <
          OHIFEXT_CONFIG.viewport.seriesPanelClosedBelowPx,
      );
    });
    observer.observe(stage);
    return () => observer.disconnect();
  }, []);
  // What the running instance was told; a new instance starts with its panel open.
  const panelClosed = useRef(false);
  useEffect(() => {
    if (!settled) {
      panelClosed.current = false;
      return;
    }
    if (narrow === panelClosed.current) return;
    panelClosed.current = narrow;
    findInstance(pane)?.setSeriesPanelClosed(narrow);
  }, [narrow, settled, pane]);
  const sketch = (revealed: boolean) => (
    <ViewerSketch
      studies={studyUids.length || (multiviewer ? 1 : priorsCount + 1)}
      rows={grid.rows}
      columns={grid.columns}
      revealed={revealed}
      panelClosed={narrow}
    />
  );
  let body: ReactNode;
  if (studyUids.length)
    body = (
      <>
        <Viewer
          key={studyUids.join(",")}
          studyUids={studyUids}
          instanceId={pane}
          className={styles.viewer}
        />
        {sketch(settled)}
      </>
    );
  else if (request === "failure")
    body = (
      <EmptyState
        icon={LuTriangleAlert}
        title={strings.failed.title}
        body={strings.failed.body}
      />
    );
  else if (request === "success")
    body = (
      <EmptyState
        icon={LuImage}
        title={strings.noStudy.title}
        body={strings.noStudy.body}
      />
    );
  else body = sketch(false);
  return (
    <div
      className={styles.pane}
      onPointerDownCapture={() =>
        dispatch(viewerActions.INSTANCE_FOCUSED({ instanceId: pane }))
      }
    >
      <div
        ref={stageRef}
        className={styles.stage}
        data-held={resizing || undefined}
        style={{ "--viewerMinWidth": `${VIEWER_MIN_WIDTH}px` } as CSSProperties}
      >
        {body}
      </div>
    </div>
  );
};

/**
 * Every viewer pane of the open case with its body and title fact.
 *
 * @returns `contents` for the panes the case opens (none without an open case) and `titleFacts`:
 *   with one viewer per study "Current" or "Prior 12 Mar 2024"; with one viewer, the image on
 *   screen ("Sag T2 · image 7/15") once known.
 */
export const useViewerPanes = (): {
  contents: Partial<Record<PaneId, ReactNode>>;
  titleFacts: Partial<Record<PaneId, string>>;
} => {
  const strings = useStrings(resolveViewerPaneStrings);
  const openCaseId = useAppSelector(selectOpenCaseId);
  const studies = useAppSelector(selectViewerStudies);
  const multiviewer = useAppSelector(selectPreferences).viewer.multiviewer;
  const image = useAppSelector(selectActiveImage);
  return useMemo(() => {
    const panes = openCaseId
      ? viewerPanesOf(studies, multiviewer)
      : ["viewer" as const];
    const priors = studies.filter((study) => study.role === "prior");
    const contents: Partial<Record<PaneId, ReactNode>> = {};
    const titleFacts: Partial<Record<PaneId, string>> = {};
    for (const pane of panes) {
      contents[pane] = <ViewerPane pane={pane} />;
      const position = priorPositionOf(pane);
      if (multiviewer && studies.length)
        titleFacts[pane] =
          position === null
            ? strings.current
            : formatUiString(strings.prior, {
                date: formatStudyDate(priors[position - 1].studyDate),
              });
      else if (image?.description)
        titleFacts[pane] = formatUiString(strings.image, {
          series: image.description,
          index: image.imageNumber,
          count: image.imageCount,
        });
    }
    return { contents, titleFacts };
  }, [openCaseId, studies, multiviewer, image, strings]);
};

export default ViewerPane;
