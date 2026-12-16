/**
 * `/pane/<id>`: one pane in its own browser window, popped out of the workspace.
 *
 * The window joins the window family as that pane (`winsync/START`), loads what the pane needs,
 * and shows the pane full size on the base layer with a way back ("Return to the workspace",
 * which asks the main window to take the pane back and closes this one). An unknown id shows
 * nothing but the way back.
 */
import { useRouter } from "next/router";
import { PaneWindow } from "@/modules/winsync/paneWindow";
import { isPaneId } from "@/modules/workstation/panes";
import { PanePlaceholder } from "@/modules/workstation/components/paneSlot";

const PanePage = () => {
  const { query } = useRouter();
  const pane =
    typeof query.id === "string" && isPaneId(query.id) ? query.id : null;
  if (!pane) return null;
  return (
    <PaneWindow pane={pane}>
      <PanePlaceholder pane={pane} />
    </PaneWindow>
  );
};

export default PanePage;
