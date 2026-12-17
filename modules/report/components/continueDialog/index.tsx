/**
 * The question at the first edit of a past version on view: take it as the base and continue
 * editing? "Yes" makes it, with the edit that asked, the live text (a new version); "No", Escape or
 * a press outside keeps the version on view unchanged.
 */
import Confirm from "@/components/confirm";
import { historyActions } from "@/modules/history/reducer";
import { useStrings } from "@/modules/i18n";
import { resolveReportStrings } from "@/modules/report/strings";
import { useAppDispatch, useAppSelector } from "@/store/hooks";

/** @returns The dialog, open while an edit is held. */
export const ContinueDialog = () => {
  const dispatch = useAppDispatch();
  const strings = useStrings(resolveReportStrings).history.continue;
  const open = useAppSelector((state) => Boolean(state.history.ui.heldEdit));
  return (
    <Confirm
      open={open}
      onCancel={() => dispatch(historyActions.EDIT_DECLINED())}
      onConfirm={() => dispatch(historyActions.EDIT_CONFIRMED())}
      title={strings.title}
      lead={strings.lead}
      cancelLabel={strings.cancel}
      confirmLabel={strings.confirm}
      confirmVariant={"primary"}
    />
  );
};

export default ContinueDialog;
