/**
 * The body a pane shows in the workspace while it lives in its own browser window: what
 * happened and two ways on — bring the pane back, or switch to its window.
 */
import { LuExternalLink } from "react-icons/lu";
import Button from "@/components/button";
import { EmptyState } from "@/components/emptyState";
import { commandActions } from "@/modules/command/reducer";
import { useStrings } from "@/modules/i18n";
import type { PaneId } from "@/modules/workstation/panes";
import { workstationActions } from "@/modules/workstation/reducer";
import { resolveWorkstationStrings } from "@/modules/workstation/strings";
import { useAppDispatch } from "@/store/hooks";

/**
 * @param props.pane - The popped pane.
 * @returns The placeholder.
 */
export const PoppedPane = ({ pane }: { pane: PaneId }) => {
  const dispatch = useAppDispatch();
  const strings = useStrings(resolveWorkstationStrings);
  return (
    <EmptyState
      icon={LuExternalLink}
      title={strings.popped.title}
      body={strings.popped.body}
    >
      <Button
        variant={"secondary"}
        size={"small"}
        onClick={() =>
          dispatch(
            commandActions.INVOKE({
              id: "dock.return",
              args: { pane },
              source: "pointer",
            }),
          )
        }
      >
        {strings.popped.returnPane}
      </Button>
      <Button
        variant={"ghost"}
        size={"small"}
        onClick={() => dispatch(workstationActions.FOCUS_PANE(pane))}
      >
        {strings.popped.raise}
      </Button>
    </EmptyState>
  );
};

export default PoppedPane;
