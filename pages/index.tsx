/**
 * `/`: the workstation. Decides what each pane holds, the
 * status bar's counts; the shell does the rest.
 */
import { ReportPane } from "@/modules/report";
import { Workstation } from "@/modules/workstation";
import { PanePlaceholder } from "@/modules/workstation/components/paneSlot";
import { Worklist } from "@/modules/worklist";
import { WorklistCounts } from "@/modules/worklist/components/counts";
import { useUnreadFact } from "@/modules/worklist/useUnreadFact";

/** Pane bodies: modules that are not connected yet show a calm placeholder. */
const CONTENTS = {
  worklist: <Worklist />,
  viewer: <PanePlaceholder pane={"viewer"} />,
  report: <ReportPane />,
  voice: <PanePlaceholder pane={"voice"} />,
};

const Home = () => {
  const unread = useUnreadFact();
  return (
    <Workstation
      contents={CONTENTS}
      statusSegments={<WorklistCounts />}
      titleFacts={unread ? { worklist: unread } : undefined}
    />
  );
};

export default Home;
