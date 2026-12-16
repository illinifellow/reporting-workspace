/**
 * The current time, refreshed every second while `ticking` (hold countdowns), else once.
 */
import { useEffect, useState } from "react";

/**
 * @param ticking - Whether to refresh every second.
 * @returns Now, ms since epoch.
 */
export const useNow = (ticking: boolean): number => {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    setNow(Date.now());
    if (!ticking) return;
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [ticking]);
  return now;
};
