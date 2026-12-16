/**
 * `/` and `/case/<id>`: the workstation. Keeps the address and the open case in step, decides what each pane holds, the
 * status bar's counts; the shell does the rest.
 */
import { useCaseRoute } from "@/modules/case/useCaseRoute";
import { ReportPane } from "@/modules/report";
import { useViewerPanes } from "@/modules/ohifext/viewerPane";
import { Workstation } from "@/modules/workstation";
import { PanePlaceholder } from "@/modules/workstation/components/paneSlot";
import { Worklist } from "@/modules/worklist";
import { WorklistCounts } from "@/modules/worklist/components/counts";
import { useUnreadFact } from "@/modules/worklist/useUnreadFact";

/** Pane bodies: modules that are not connected yet show a calm placeholder. */
const CONTENTS = {
  worklist: <Worklist />,
  report: <ReportPane />,
  voice: <PanePlaceholder pane={"voice"} />,
};

const Home = () => {
  useCaseRoute();
  const unread = useUnreadFact();
  const viewer = useViewerPanes();
  return (
    <Workstation
      contents={{ ...CONTENTS, ...viewer.contents }}
      statusSegments={<WorklistCounts />}
      titleFacts={{
        ...viewer.titleFacts,
        ...(unread ? { worklist: unread } : {}),
      }}
    />
  );
};

export default Home;
