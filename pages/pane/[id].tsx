/**
 * `/pane/<id>`: one pane in its own browser window, popped out of the workspace.
 *
 * The window joins the window family as that pane (`winsync/START`), loads what the pane needs,
 * and shows the pane full size on the base layer with a way back ("Return to the workspace",
 * which asks the main window to take the pane back and closes this one). An unknown id shows
 * nothing but the way back.
 */
import { useRouter } from "next/router";
import { PaneBoundary } from "@/modules/error/screen";
import { PaneWindow } from "@/modules/winsync/paneWindow";
import { paneBody } from "@/modules/workstation/bodies";
import { isPaneId } from "@/modules/workstation/panes";

const PanePage = () => {
  const { query } = useRouter();
  const pane =
    typeof query.id === "string" && isPaneId(query.id) ? query.id : null;
  if (!pane) return null;
  return (
    <PaneWindow pane={pane}>
      <PaneBoundary pane={pane}>{paneBody(pane, "window")}</PaneBoundary>
    </PaneWindow>
  );
};

export default PanePage;
