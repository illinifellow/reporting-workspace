/**
 * The leave guard: asks the browser to confirm closing or reloading the tab while
 * {@link readLeaveReasons} lists something that would be left behind (typed text not yet saved, a
 * case waiting for this reader's Sign). The browser shows its own prompt; a page may not word it.
 */
import { useEffect } from "react";
import { useStore } from "react-redux";
import { readLeaveReasons } from "@/modules/leave/work";
import { logger } from "@/modules/logger";
import type { RootState } from "@/store/state";

/**
 * Mounted once per window; renders nothing.
 *
 * @returns `null`.
 */
export const LeaveGuard = () => {
  const store = useStore<RootState>();
  useEffect(() => {
    const onBeforeUnload = (event: BeforeUnloadEvent) => {
      const reasons = readLeaveReasons(store.getState());
      if (!reasons.length) return;
      logger.warn("leave: closing the tab was asked to confirm", {
        reasons: reasons.join(","),
      });
      event.preventDefault();
      // Older engines show the prompt only when a return value is set.
      event.returnValue = "";
    };
    window.addEventListener("beforeunload", onBeforeUnload);
    return () => window.removeEventListener("beforeunload", onBeforeUnload);
  }, [store]);
  return null;
};
