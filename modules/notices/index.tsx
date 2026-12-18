/**
 * @file The workstation's toast stack, bound to the store: the notices slice drawn by the
 * impersonal {@link Notif} stack; a notice's button dispatches the action it carries and hides it,
 * its close button hides it, and the pointer over it pauses its countdown.
 */
import Notif from "@/components/notif";
import { noticesActions } from "@/modules/notices/reducer";
import { selectNotices } from "@/modules/notices/selectors";
import { resolveNoticesStrings } from "@/modules/notices/strings";
import { useStrings } from "@/modules/i18n";
import { useAppDispatch, useAppSelector } from "@/store/hooks";

/** @returns The stack. */
export const Notices = () => {
  const dispatch = useAppDispatch();
  const notices = useAppSelector(selectNotices);
  const strings = useStrings(resolveNoticesStrings);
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
      closeLabel={strings.close}
      onClose={(id) => dispatch(noticesActions.HIDE({ id }))}
      onPointerIn={(id) => dispatch(noticesActions.PAUSE({ id }))}
      onPointerOut={(id) => dispatch(noticesActions.RESUME({ id }))}
    />
  );
};

export default Notices;
