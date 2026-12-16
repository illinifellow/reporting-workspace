/**
 * The current time on the server's clock (`store/serverClock`), refreshed every `clockTickMs` of
 * `modules/worklist/config.yaml` while `ticking` (hold countdowns), else every `idleTickMs` when
 * given (queue times), else once. Server time, so a countdown to a deadline the server set ends when
 * the server says it ends, whatever the browser's clock shows.
 */
import { useEffect, useState } from "react";
import { WORKLIST_CONFIG } from "@/modules/worklist/config";
import { readServerNow } from "@/store/serverClock";

/**
 * @param ticking - Whether to refresh on every tick.
 * @param idleTickMs - Refresh period while not ticking, ms; absent: no refresh.
 * @returns Now on the server's clock, ms since epoch.
 */
export const useNow = (ticking: boolean, idleTickMs?: number): number => {
  const [now, setNow] = useState(() => readServerNow());
  useEffect(() => {
    setNow(readServerNow());
    const period = ticking ? WORKLIST_CONFIG.clockTickMs : idleTickMs;
    if (!period) return;
    const timer = window.setInterval(() => setNow(readServerNow()), period);
    return () => window.clearInterval(timer);
  }, [ticking, idleTickMs]);
  return now;
};
