/**
 * @file Selectors of the `attention` slice and the sight test it rests on.
 */
import type { AttentionReason } from "@/modules/attention/reducer";
import type { PaneId } from "@/modules/workstation/panes";
import {
  selectClosedPanes,
  selectFoldedPanes,
} from "@/modules/workstation/selectors";
import type { RootState } from "@/store/state";

/**
 * @param state - Root state.
 * @returns The reason of every marked pane.
 */
export const selectAttentionMarks = (state: RootState) =>
  state.attention.data.marks;

/**
 * @param state - Root state.
 * @param pane - Any pane.
 * @returns The reason the pane asks for attention, or `null` when it is not marked.
 */
export const selectPaneAttention = (
  state: RootState,
  pane: PaneId,
): AttentionReason | null => state.attention.data.marks[pane] ?? null;

/**
 * Whether the reader can see a pane: shown and not minified. A pane in its own window counts as
 * in sight.
 *
 * @param state - Root state.
 * @param pane - Any pane.
 * @returns `false` for a closed or collapsed pane, else `true`.
 */
export const selectPaneInSight = (state: RootState, pane: PaneId): boolean =>
  !selectClosedPanes(state).includes(pane) &&
  !selectFoldedPanes(state).includes(pane);
