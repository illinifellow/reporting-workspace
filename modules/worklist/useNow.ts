/**
 * The current time on the server's clock (`store/serverClock`), refreshed every `clockTickMs` of
 * `modules/worklist/config.yaml` while `ticking` (hold countdowns), else once. Server time, so a
 * countdown to a deadline the server set ends when the server says it ends, whatever the browser's
 * clock shows.
 */
import { useEffect, useState } from "react";
import { WORKLIST_CONFIG } from "@/modules/worklist/config";
import { readServerNow } from "@/store/serverClock";

/**
 * @param ticking - Whether to refresh on every tick.
 * @returns Now on the server's clock, ms since epoch.
 */
export const useNow = (ticking: boolean): number => {
  const [now, setNow] = useState(() => readServerNow());
  useEffect(() => {
    setNow(readServerNow());
    if (!ticking) return;
    const timer = window.setInterval(
      () => setNow(readServerNow()),
      WORKLIST_CONFIG.clockTickMs,
    );
    return () => window.clearInterval(timer);
  }, [ticking]);
  return now;
};
