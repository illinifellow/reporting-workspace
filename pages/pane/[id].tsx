/**
 * `/pane/<id>`: one pane in its own browser window, popped out of the workspace.
 *
 * The window joins the window family as that pane (`winsync/START`), loads what the pane needs,
 * and shows the pane full size on the base layer with a way back ("Return to the workspace",
 * which asks the main window to take the pane back and closes this one). An unknown id shows
 * nothing but the way back. A pane that needs a case says so while no case is open in the window
 * family, as the workspace hides it then.
 */
import { useRouter } from "next/router";
import { EmptyState } from "@/components/emptyState";
import { selectOpenCaseId } from "@/modules/case/selectors";
import { useStrings } from "@/modules/i18n";
import { PaneBoundary } from "@/modules/error/screen";
import { PaneWindow } from "@/modules/winsync/paneWindow";
import { paneBody } from "@/modules/workstation/bodies";
import { PANE_ICONS } from "@/modules/workstation/commands";
import { CASE_PANES, isPaneId, paneFamily } from "@/modules/workstation/panes";
import { resolveWorkstationStrings } from "@/modules/workstation/strings";
import { useAppSelector } from "@/store/hooks";

const PanePage = () => {
  const { query } = useRouter();
  const strings = useStrings(resolveWorkstationStrings);
  const openCaseId = useAppSelector(selectOpenCaseId);
  const pane =
    typeof query.id === "string" && isPaneId(query.id) ? query.id : null;
  if (!pane) return null;
  const family = paneFamily(pane);
  return (
    <PaneWindow pane={pane}>
      <PaneBoundary pane={pane}>
        {openCaseId || !CASE_PANES.includes(family) ? (
          paneBody(pane, "window")
        ) : (
          <EmptyState icon={PANE_ICONS[family]} title={strings.window.noCase} />
        )}
      </PaneBoundary>
    </PaneWindow>
  );
};

export default PanePage;
