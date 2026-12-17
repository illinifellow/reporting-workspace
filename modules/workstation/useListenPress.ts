/**
 * The side bar microphone's press: a click starts listening for a spoken command and a second
 * click stops it; pressed and held, it listens while held and stops on release; Escape stops it.
 * Every change goes through the `voice.listen` command, the same one the push-to-talk chord and a
 * held leader key run.
 */
import {
  useEffect,
  useRef,
  type KeyboardEvent,
  type PointerEvent,
} from "react";
import { commandActions } from "@/modules/command/reducer";
import { SHORTCUTS_CONFIG } from "@/modules/shortcuts/config";
import { useAppDispatch } from "@/store/hooks";

/**
 * @param listening - Whether the workstation listens now.
 * @returns The button's handlers: pointer down and up (click or hold) and keys (Enter, Space).
 */
export const useListenPress = (listening: boolean) => {
  const dispatch = useAppDispatch();
  const pressedAt = useRef<number | null>(null);
  const wasListening = useRef(false);
  const listen = (on: boolean) =>
    dispatch(
      commandActions.INVOKE({
        id: "voice.listen",
        args: { on },
        source: "pointer",
      }),
    );
  useEffect(() => {
    if (!listening) return;
    const stopOnEscape = (event: globalThis.KeyboardEvent) => {
      if (event.key === "Escape") listen(false);
    };
    document.addEventListener("keydown", stopOnEscape);
    return () => document.removeEventListener("keydown", stopOnEscape);
    // `listen` only dispatches; the listener follows the listening state alone.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [listening]);
  return {
    onPointerDown: (event: PointerEvent<HTMLButtonElement>) => {
      if (event.button > 0) return;
      pressedAt.current = performance.now();
      wasListening.current = listening;
      if (!listening) listen(true);
    },
    onPointerUp: () => {
      const at = pressedAt.current;
      pressedAt.current = null;
      if (at === null) return;
      const held = performance.now() - at >= SHORTCUTS_CONFIG.leader.holdMs;
      // A hold listened while held; a click on a listening microphone stops it.
      if (held || wasListening.current) listen(false);
    },
    onKeyDown: (event: KeyboardEvent<HTMLButtonElement>) => {
      if (event.key !== "Enter" && event.key !== " ") return;
      event.preventDefault();
      listen(!listening);
    },
  };
};
