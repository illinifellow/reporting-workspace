/**
 * Mounts the keyboard layer on the window for the life of the workstation.
 *
 * Listens in the capture phase, so a chord is seen before a pane's own handlers; a window that
 * loses focus drops a half-typed leader sequence.
 */
import { useEffect } from "react";
import { useStore } from "react-redux";
import { createKeyboardLayer } from "@/modules/shortcuts/layer";
import type { RootState } from "@/store/state";

/** Attaches the keyboard layer to the window. */
export const useKeyboardLayer = (): void => {
  const store = useStore<RootState>();
  useEffect(() => {
    const layer = createKeyboardLayer({
      getState: store.getState,
      dispatch: store.dispatch,
    });
    const blur = () => layer.reset();
    window.addEventListener("keydown", layer.onKeyDown, true);
    window.addEventListener("keyup", layer.onKeyUp, true);
    window.addEventListener("blur", blur);
    return () => {
      window.removeEventListener("keydown", layer.onKeyDown, true);
      window.removeEventListener("keyup", layer.onKeyUp, true);
      window.removeEventListener("blur", blur);
    };
  }, [store]);
};
