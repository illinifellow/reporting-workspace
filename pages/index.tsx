/**
 * `/` and `/cases/<id>`: the workstation. Keeps the address and the open case in step, decides what each pane holds, the
 * status bar's counts; the shell does the rest. Each pane body is guarded on its own, so a crash in
 * one pane leaves the others working.
 */
import { useCaseRoute } from "@/modules/case/useCaseRoute";
import { PaneBoundary } from "@/modules/error/screen";
import { useViewerPanes } from "@/modules/ohifext/viewerPane";
import { Workstation } from "@/modules/workstation";
import { paneBody } from "@/modules/workstation/bodies";
import { PANE_IDS } from "@/modules/workstation/panes";
import { WorklistCounts } from "@/modules/worklist/components/counts";
import { useUnreadFact } from "@/modules/worklist/useUnreadFact";

/** Docked bodies of the configured panes, from the pane registry. */
const CONTENTS = Object.fromEntries(
  PANE_IDS.map((pane) => [pane, paneBody(pane, "dock")]),
);

const Home = () => {
  useCaseRoute();
  const unread = useUnreadFact();
  const viewer = useViewerPanes();
  return (
    <Workstation
      contents={Object.fromEntries(
        Object.entries({ ...CONTENTS, ...viewer.contents }).map(
          ([pane, body]) => [
            pane,
            <PaneBoundary key={pane} pane={pane}>
              {body}
            </PaneBoundary>,
          ],
        ),
      )}
      statusSegments={<WorklistCounts />}
      titleFacts={{
        ...viewer.titleFacts,
        ...(unread ? { worklist: unread } : {}),
      }}
    />
  );
};

export default Home;
