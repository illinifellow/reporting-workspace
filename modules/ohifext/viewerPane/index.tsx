/**
 * The body of a viewer pane: the viewer's toolbar on its own row (every mouse tool on the left,
 * the one labelled "Add key image" on the right) and below it the embedded OHIF viewer on the
 * studies the pane shows (`panes.ts`), its instance id being the pane id.
 *
 * Every toolbar button is a `CommandButton` of a `viewer.*` command, so buttons, chords, the
 * palette and voice act the same way, on the viewer of the last focus; a press anywhere in the pane
 * makes this pane's viewer that viewer first. `useViewerPanes` gives the page every viewer pane of
 * the open case with its body and its title fact.
 */
import { useMemo, type ReactNode } from "react";
import { LuImage, LuTriangleAlert } from "react-icons/lu";
import { EmptyState } from "@/components/emptyState";
import { selectOpenCaseId } from "@/modules/case/selectors";
import { CommandButton } from "@/modules/command/commandButton";
import { resolveCommandStrings } from "@/modules/command/strings";
import { ViewerSketch } from "@/modules/ohifext/components/sketch";
import { formatUiString, useStrings } from "@/modules/i18n";
import {
  KEY_IMAGE_COMMAND_ID,
  LEVELS_COMMAND_ID,
  VIEWER_TOOLS,
} from "@/modules/ohifext/commands";
import {
  gridOfPane,
  studiesOfPane,
  viewerPanesOf,
} from "@/modules/ohifext/panes";
import { viewerActions } from "@/modules/ohifext/reducer";
import {
  selectActiveImage,
  selectLevelsVisible,
  selectViewerSettled,
  selectViewerStudies,
  selectViewerTool,
} from "@/modules/ohifext/selectors";
import { resolveViewerPaneStrings } from "@/modules/ohifext/strings";
import { selectPreferences } from "@/modules/settings/selectors";
import { Viewer } from "@/modules/viewer";
import { selectCases } from "@/modules/worklist/selectors";
import { priorPositionOf, type PaneId } from "@/modules/workstation/panes";
import styles from "@/modules/ohifext/viewerPane/index.module.scss";
import { useAppDispatch, useAppSelector } from "@/store/hooks";

/** The study date as a title shows it: `12 Mar 2024`. */
const formatStudyDate = (isoDate: string) =>
  new Date(`${isoDate}T00:00:00`).toLocaleDateString("en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
  });

/** Commands after the mouse tools, in toolbar order. */
const VIEW_COMMANDS = [
  "viewer.reset",
  "viewer.layout",
  "viewer.viewport.maximize",
];

/**
 * The toolbar of one viewer pane.
 *
 * @param props.pane - The pane (its viewer instance id).
 * @returns The toolbar row.
 */
const Toolbar = ({ pane }: { pane: PaneId }) => {
  const strings = useStrings(resolveViewerPaneStrings);
  const commandStrings = useStrings(resolveCommandStrings);
  const tool = useAppSelector((state) => selectViewerTool(state, pane));
  const levelsVisible = useAppSelector(selectLevelsVisible);
  return (
    <div
      className={styles.toolbar}
      role={"toolbar"}
      aria-label={strings.toolbar}
    >
      <div className={styles.tools}>
        {VIEWER_TOOLS.map((entry) => (
          <CommandButton
            key={entry.id}
            id={entry.id}
            size={"small"}
            active={tool === entry.tool}
          />
        ))}
        <span className={styles.separator} aria-hidden={"true"} />
        {VIEW_COMMANDS.map((id) => (
          <CommandButton key={id} id={id} size={"small"} />
        ))}
        <CommandButton
          id={LEVELS_COMMAND_ID}
          size={"small"}
          active={levelsVisible}
        />
      </div>
      <CommandButton
        id={KEY_IMAGE_COMMAND_ID}
        variant={"primary"}
        size={"small"}
        label={commandStrings.short[KEY_IMAGE_COMMAND_ID]}
      />
    </div>
  );
};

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
  const sketch = (revealed: boolean) => (
    <ViewerSketch
      studies={studyUids.length || (multiviewer ? 1 : priorsCount + 1)}
      rows={grid.rows}
      columns={grid.columns}
      revealed={revealed}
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
      <Toolbar pane={pane} />
      <div className={styles.stage}>{body}</div>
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
