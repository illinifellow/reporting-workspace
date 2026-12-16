/**
 * The pane registry: what each configured pane shows, in the dock and in its own window.
 *
 * `config.yaml` declares the panes; this map binds each to its module's body for the two places a
 * pane lives. A pane with no body here shows its calm placeholder. The viewer's docked bodies come
 * from the viewer module (`useViewerPanes`), which also adds a pane per prior study.
 */
import { useEffect, type ReactNode } from "react";
import { ViewerPane } from "@/modules/ohifext/viewerPane";
import { ReportPane } from "@/modules/report";
import { VoicePane } from "@/modules/voice";
import { Worklist } from "@/modules/worklist";
import { worklistActions } from "@/modules/worklist/reducer";
import { PanePlaceholder } from "@/modules/workstation/components/paneSlot";
import {
  paneFamily,
  type BasePaneId,
  type PaneId,
} from "@/modules/workstation/panes";
import { useAppDispatch } from "@/store/hooks";

/** Where a pane is shown: in the dock, or alone in its own browser window. */
export type PanePlace = "dock" | "window";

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

/** Bodies of the panes by place; a body receives the pane id (a prior viewer pane included). */
const PANE_BODIES: Partial<
  Record<BasePaneId, Partial<Record<PanePlace, (pane: PaneId) => ReactNode>>>
> = {
  worklist: { dock: () => <Worklist />, window: () => <WindowWorklist /> },
  report: { dock: () => <ReportPane />, window: () => <ReportPane /> },
  viewer: { window: (pane) => <ViewerPane pane={pane} /> },
  voice: { dock: () => <VoicePane />, window: () => <VoicePane /> },
};

/**
 * The body of a pane.
 *
 * @param pane - Any pane id.
 * @param place - Where the pane is shown.
 * @returns The pane's body for that place, else its placeholder.
 */
export const paneBody = (pane: PaneId, place: PanePlace): ReactNode =>
  PANE_BODIES[paneFamily(pane)]?.[place]?.(pane) ?? (
    <PanePlaceholder pane={pane} />
  );
