/**
 * `/`: the workstation. Decides what each pane holds, the welcome screen's workload and the
 * status bar's counts; the shell does the rest.
 */
import { Workstation } from "@/modules/workstation";
import { PanePlaceholder } from "@/modules/workstation/components/paneSlot";
import { Worklist } from "@/modules/worklist";
import { WorklistCounts } from "@/modules/worklist/components/counts";
import { WorkloadChips } from "@/modules/worklist/components/workload";
import { useUnreadFact } from "@/modules/worklist/useUnreadFact";

/** Pane bodies: modules that are not connected yet show a calm placeholder. */
const CONTENTS = {
  worklist: <Worklist />,
  viewer: <PanePlaceholder pane={"viewer"} />,
  report: <PanePlaceholder pane={"report"} />,
  voice: <PanePlaceholder pane={"voice"} />,
};

const Home = () => {
  const unread = useUnreadFact();
  return (
    <Workstation
      contents={CONTENTS}
      workload={<WorkloadChips />}
      statusSegments={<WorklistCounts />}
      titleFacts={unread ? { worklist: unread } : undefined}
    />
  );
};

export default Home;
