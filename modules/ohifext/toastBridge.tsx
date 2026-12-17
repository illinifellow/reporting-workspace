/**
 * The viewer's toasts as the workspace's notices.
 *
 * OHIF raises toasts through sonner in two ways: its notification service (already routed to the
 * platform by the adapter) and, in places such as its error boundary ("Something went wrong in …",
 * with a "Show Details" button), straight through its notification context. {@link ToastBridge}
 * reads sonner's store, posts every new toast as a notice of the workspace (bottom-left, our look)
 * and dismisses it from sonner, whose own toaster is never shown (`look.scss`). A toast's button
 * becomes the notice's button: its press dispatches `viewer/TOAST_ACTION_PRESSED`, and
 * {@link runToastAction} calls the toast's own callback (opening OHIF's details dialog).
 */
import { useEffect, type MouseEvent as ReactMouseEvent } from "react";
import { toast, useSonner, type ToastT } from "sonner";
import {
  noticesActions,
  type NoticeAction,
  type NoticeKind,
} from "@/modules/notices/reducer";
import { viewerActions } from "@/modules/ohifext/reducer";
import { useAppDispatch } from "@/store/hooks";

/** Ids of the toasts already posted, shared by every viewer pane so a toast posts once. */
const POSTED = new Set<string | number>();

/**
 * A toast button's callback. Declared as a method, so sonner's handler (typed for a click event)
 * fits it; OHIF's handlers read no event, and a press relayed through the store has none.
 */
interface ToastCallback {
  press(event?: ReactMouseEvent<HTMLButtonElement>): void;
}

/** Callbacks of the posted toasts' buttons, by toast id. */
const CALLBACKS = new Map<string, ToastCallback>();

/** Sonner's toast types and the notice kinds they become. */
const KINDS: Record<string, NoticeKind> = {
  error: "error",
  warning: "warning",
  success: "success",
  info: "info",
};

/**
 * Reads a toast's title or description as text.
 *
 * @param value - The field; a function or element yields no text.
 * @returns The text, or an empty string.
 */
const textOf = (value: unknown): string =>
  typeof value === "string" || typeof value === "number" ? String(value) : "";

/**
 * Runs the button callback of a posted toast; nothing when the id is unknown.
 *
 * @param id - The toast's id as posted.
 */
export const runToastAction = (id: string) => CALLBACKS.get(id)?.press();

/**
 * Posts sonner's toasts as notices; mount once per viewer pane (posting is shared).
 *
 * @returns Nothing visible.
 */
export const ToastBridge = () => {
  const dispatch = useAppDispatch();
  const { toasts } = useSonner();
  useEffect(() => {
    for (const item of toasts as ToastT[]) {
      if (POSTED.has(item.id)) continue;
      POSTED.add(item.id);
      toast.dismiss(item.id);
      const message = [textOf(item.title), textOf(item.description)]
        .filter(Boolean)
        .join(" ");
      if (!message) continue;
      const id = String(item.id);
      const action = item.action;
      let button: NoticeAction | undefined;
      if (action && typeof action === "object" && "onClick" in action) {
        CALLBACKS.set(id, { press: action.onClick });
        button = {
          label: textOf(action.label),
          action: viewerActions.TOAST_ACTION_PRESSED({ id }),
        };
      }
      dispatch(
        noticesActions.SHOW({
          kind: KINDS[item.type ?? ""] ?? "neutral",
          message,
          button,
          sticky: item.duration === 0 || item.duration === Infinity,
        }),
      );
    }
  }, [toasts, dispatch]);
  return null;
};

export default ToastBridge;
