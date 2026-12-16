/**
 * Which window of the family shows a pane: a pane window shows its own pane, the main window every
 * pane that is not popped out. Commands and key-image requests use it to run where the pane is.
 */
import type { PaneId } from "@/modules/workstation/panes";
import type { RootState } from "@/store/state";

/**
 * Whether a pane is shown in this window.
 *
 * @param state - Root state.
 * @param pane - Pane id (a viewer instance id is its pane id).
 * @returns For a pane window, whether it is that pane; for the main window, whether the pane is not
 *   popped out.
 */
export const hostsPane = (state: RootState, pane: string): boolean => {
  const role = state.winsync.data.role;
  if (role?.kind === "pane") return role.pane === pane;
  return !state.workstation.data.popped.includes(pane as PaneId);
};
