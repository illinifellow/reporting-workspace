/**
 * @file The workstation's toast stack, bound to the store: the notices slice drawn by the
 * impersonal {@link NoticeStack}; a notice's button dispatches the action it carries and hides it.
 */
import NoticeStack from "@/components/noticestack";
import { noticesActions } from "@/modules/notices/reducer";
import { selectNotices } from "@/modules/notices/selectors";
import { useAppDispatch, useAppSelector } from "@/store/hooks";

/** @returns The stack. */
export const Notices = () => {
  const dispatch = useAppDispatch();
  const notices = useAppSelector(selectNotices);
  return (
    <NoticeStack
      notices={notices}
      onButton={(id) => {
        const button = notices.find((notice) => notice.id === id)?.button;
        if (!button) return;
        dispatch(button.action);
        dispatch(noticesActions.HIDE({ id }));
      }}
    />
  );
};

export default Notices;
