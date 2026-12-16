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
 * When a case's report was last edited, relative to now: "just now", "5 min ago", "2 h ago",
 * "yesterday", "3 days ago".
 *
 * @param iso - The edit time.
 * @param now - The current time, epoch ms.
 * @param strings - The worklist copy.
 * @returns The relative time.
 */
export const formatEdited = (
  iso: string,
  now: number,
  strings: Pick<
    WorklistStrings,
    "justNow" | "minutesAgo" | "hoursAgo" | "yesterday" | "daysAgo"
  >,
): string => {
  const at = Date.parse(iso);
  const minutes = Math.floor((now - at) / 60_000);
  if (minutes < 1) return strings.justNow;
  if (minutes < 60)
    return formatUiString(strings.minutesAgo, { count: minutes });
  const days = Math.round((dayStart(now) - dayStart(at)) / DAY_MS);
  if (days <= 0)
    return formatUiString(strings.hoursAgo, {
      count: Math.floor(minutes / 60),
    });
  if (days === 1) return strings.yesterday;
  return formatUiString(strings.daysAgo, { count: days });
};

/**
 * A study date, always with its year ("9 Jul 2025"); `exact` gives the full form for a tooltip
 * ("Wednesday, 9 July 2025").
 *
 * @param isoDate - `YYYY-MM-DD`.
 * @param exact - The full form.
 * @returns The date.
 */
export const formatStudyDate = (isoDate: string, exact = false): string =>
  new Date(`${isoDate}T00:00:00`).toLocaleDateString(
    "en-GB",
    exact
      ? { weekday: "long", day: "numeric", month: "long", year: "numeric" }
      : { day: "numeric", month: "short", year: "numeric" },
  );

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
 * The template of a case's priors count: a fixed phrase for none, else a `{count}` template.
 *
 * @param count - Prior studies.
 * @param strings - Worklist strings.
 * @returns The template, to fill with `{ count }`.
 */
export const priorsTemplate = (
  count: number,
  strings: Pick<WorklistStrings, "priors" | "onePrior" | "noPriors">,
): string =>
  count === 0
    ? strings.noPriors
    : count === 1
      ? strings.onePrior
      : strings.priors;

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
): string => formatUiString(priorsTemplate(count, strings), { count });

/**
 * @param iso - A moment.
 * @returns It in full for a tooltip ("16 Dec 2026, 13:00").
 */
export const formatExactTime = (iso: string): string =>
  new Date(iso).toLocaleString("en-GB", {
    dateStyle: "medium",
    timeStyle: "short",
  });
