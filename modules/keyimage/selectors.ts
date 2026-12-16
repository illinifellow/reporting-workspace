/**
 * The key-image availability every input reads: the viewer's "Add key image" button, its shortcut,
 * a drop on the editor and voice.
 *
 * A key image can be inserted when the open case's report is editable and the reader has placed a
 * caret in it at least once (the editor remembers it while focus is in the viewer). The command
 * context carries the same facts as `reportCanInsertKeyImage` and `reportKeyImageBlock`.
 */
import { selectKeyImageBlock } from "@/modules/report/selectors";
import type { RootState } from "@/store/state";

/**
 * Why a key image cannot be inserted now.
 *
 * @param state - Root state.
 * @returns `null` when it can, else a reason key of `modules/command/strings.yaml` → `reasons`:
 *   `noCase`, `reportLoading`, `reportSigned` or `placeCaretFirst`.
 */
export const selectKeyImageInsertBlock = (state: RootState): string | null =>
  selectKeyImageBlock(state);

/**
 * @param state - Root state.
 * @returns Whether a captured frame would be inserted into the report now.
 */
export const selectCanInsertKeyImage = (state: RootState): boolean =>
  selectKeyImageBlock(state) === null;

/**
 * @param state - Root state.
 * @returns Capture requests awaiting the viewer, by request id.
 */
export const selectPendingCaptures = (state: RootState) =>
  state.keyImage.ui.pending;
