/**
 * `/`: the workstation. Decides what each pane holds; the shell does the rest.
 */
import { Workstation } from "@/modules/workstation";
import { PanePlaceholder } from "@/modules/workstation/components/paneSlot";

/** Pane bodies: modules that are not connected yet show a calm placeholder. */
const CONTENTS = {
  worklist: <PanePlaceholder pane={"worklist"} />,
  viewer: <PanePlaceholder pane={"viewer"} />,
  report: <PanePlaceholder pane={"report"} />,
  voice: <PanePlaceholder pane={"voice"} />,
};

const Home = () => <Workstation contents={CONTENTS} />;

export default Home;
