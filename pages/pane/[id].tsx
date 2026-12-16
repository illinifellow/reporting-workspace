/**
 * `/pane/<id>`: one pane in its own browser window, popped out of the workspace.
 *
 * The window joins the window family as that pane (`winsync/START`), loads what the pane needs,
 * and shows the pane full size on the base layer with a way back ("Return to the workspace",
 * which asks the main window to take the pane back and closes this one). An unknown id shows
 * nothing but the way back.
 */
import { useRouter } from "next/router";
import { useEffect, type ReactNode } from "react";
import { ReportPane } from "@/modules/report";
import { ViewerPane } from "@/modules/ohifext/viewerPane";
import { PaneWindow } from "@/modules/winsync/paneWindow";
import { isPaneId, paneFamily } from "@/modules/workstation/panes";
import { PanePlaceholder } from "@/modules/workstation/components/paneSlot";
import { Worklist } from "@/modules/worklist";
import { worklistActions } from "@/modules/worklist/reducer";
import { useAppDispatch } from "@/store/hooks";
import { PaneBoundary } from "@/modules/error/screen";

/**
 * The worklist in its own window: it loads and refreshes its list itself.
 *
 * @returns The worklist, started.
 */
const WindowWorklist = () => {
  const dispatch = useAppDispatch();
  useEffect(() => {
    dispatch(worklistActions.START());
  }, [dispatch]);
  return <Worklist />;
};

/** Bodies of the panes a window can hold. */
const BODIES: Record<string, ReactNode> = {
  worklist: <WindowWorklist />,
  report: <ReportPane />,
};

const PanePage = () => {
  const { query } = useRouter();
  const pane =
    typeof query.id === "string" && isPaneId(query.id) ? query.id : null;
  if (!pane) return null;
  return (
    <PaneWindow pane={pane}>
      <PaneBoundary pane={pane}>
        {paneFamily(pane) === "viewer" ? (
          <ViewerPane pane={pane} />
        ) : (
          (BODIES[pane] ?? <PanePlaceholder pane={pane} />)
        )}
      </PaneBoundary>
    </PaneWindow>
  );
};

export default PanePage;
