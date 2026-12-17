/**
 * @file The workstation's toast stack, bound to the store: the notices slice drawn by the
 * impersonal {@link Notif} stack; a notice's button dispatches the action it carries and hides it.
 */
import Notif from "@/components/notif";
import { noticesActions } from "@/modules/notices/reducer";
import { selectNotices } from "@/modules/notices/selectors";
import { useAppDispatch, useAppSelector } from "@/store/hooks";

/** @returns The stack. */
export const Notices = () => {
  const dispatch = useAppDispatch();
  const notices = useAppSelector(selectNotices);
  return (
    <Notif
      notifications={notices.map(
        ({ id, kind, message, shown, link, button, detail }) => ({
          id,
          type: kind.toUpperCase(),
          message,
          isVisible: shown,
          link,
          command: button && { label: button.label },
          detail,
        }),
      )}
      onCommand={(id) => {
        const button = notices.find((notice) => notice.id === id)?.button;
        if (!button) return;
        dispatch(button.action);
        dispatch(noticesActions.HIDE({ id }));
      }}
    />
  );
};

export default Notices;
