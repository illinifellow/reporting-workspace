/**
 * How the worklist writes times, dates and the hold countdown.
 */
import { formatUiString } from "@/modules/i18n";
import type { WorklistStrings } from "@/modules/worklist/strings";

const DAY_MS = 86_400_000;

/**
 * The start of a day in the browser's time zone.
 *
 * @param at - Milliseconds since epoch.
 * @returns Midnight of that day, ms.
 */
const dayStart = (at: number): number => {
  const date = new Date(at);
  date.setHours(0, 0, 0, 0);
  return date.getTime();
};

/**
 * When a case was last updated, relative to now.
 *
 * @param iso - ISO time.
 * @param now - Now, ms.
 * @param strings - Worklist copy.
 * @returns `14:32` today, `yesterday`, else `n days ago`.
 */
export const formatUpdated = (
  iso: string,
  now: number,
  strings: Pick<WorklistStrings, "yesterday" | "daysAgo">,
): string => {
  const at = Date.parse(iso);
  const days = Math.round((dayStart(now) - dayStart(at)) / DAY_MS);
  if (days <= 0)
    return new Date(at).toLocaleTimeString([], {
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
    });
  if (days === 1) return strings.yesterday;
  return formatUiString(strings.daysAgo, { count: days });
};

/**
 * A study date as the worklist shows it.
 *
 * @param isoDate - `YYYY-MM-DD`.
 * @param long - With the year (the table) or without (cards).
 * @returns `16 Dec` or `16 Dec 2026`.
 */
export const formatStudyDate = (isoDate: string, long = false): string =>
  new Date(`${isoDate}T00:00:00`).toLocaleDateString("en-GB", {
    day: "numeric",
    month: "short",
    ...(long ? { year: "numeric" } : {}),
  });

/**
 * Time left of a hold.
 *
 * @param holdUntil - ISO end of the hold.
 * @param now - Now, ms.
 * @returns `m:ss`, `0:00` once it has ended.
 */
export const formatHoldLeft = (holdUntil: string, now: number): string => {
  const left = Math.max(0, Math.ceil((Date.parse(holdUntil) - now) / 1000));
  return `${Math.floor(left / 60)}:${String(left % 60).padStart(2, "0")}`;
};

/**
 * The priors part of a case's line.
 *
 * @param count - Number of priors.
 * @param strings - Worklist copy.
 * @returns `no priors`, `1 prior` or `n priors`.
 */
export const formatPriors = (
  count: number,
  strings: Pick<WorklistStrings, "priors" | "onePrior" | "noPriors">,
): string =>
  count === 0
    ? strings.noPriors
    : count === 1
      ? strings.onePrior
      : formatUiString(strings.priors, { count });
