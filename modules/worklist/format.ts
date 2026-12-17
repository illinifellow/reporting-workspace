/**
 * How the worklist writes times, dates and the hold countdown.
 */
import { formatUiString } from "@/modules/i18n";
import type { WorklistStrings } from "@/modules/worklist/strings";
import { formatDateTime } from "@/modules/datetime";
import { WORKLIST_CONFIG } from "@/modules/worklist/config";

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
  formatDateTime(isoDate, exact ? "studyDateLong" : "studyDate");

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
  formatDateTime(iso, "exact");

/**
 * The priors part of a case with the latest prior's date: "no priors", "2 priors · last 22 May 2020".
 *
 * @param count - Number of priors.
 * @param lastDate - ISO date of the latest prior; `null` without priors.
 * @param strings - Worklist copy.
 * @returns The summary.
 */
export const formatPriorsSummary = (
  count: number,
  lastDate: string | null,
  strings: Pick<
    WorklistStrings,
    "priors" | "onePrior" | "noPriors" | "priorsSummary"
  >,
): string =>
  lastDate === null || count === 0
    ? formatPriors(count, strings)
    : formatUiString(strings.priorsSummary, {
        priors: formatPriors(count, strings),
        date: formatStudyDate(lastDate),
      });

/**
 * A time span as the queue shows it, whole units rounded down: "12 min", "2 h", "3 d".
 *
 * @param ms - The span; below a minute reads as one minute.
 * @param strings - Worklist copy.
 * @returns The span.
 */
export const formatDuration = (
  ms: number,
  strings: Pick<
    WorklistStrings,
    "durationMinutes" | "durationHours" | "durationDays"
  >,
): string => {
  const minutes = Math.max(1, Math.floor(ms / 60_000));
  if (minutes < 60)
    return formatUiString(strings.durationMinutes, { count: minutes });
  const hours = Math.floor(minutes / 60);
  if (hours < 24)
    return formatUiString(strings.durationHours, { count: hours });
  return formatUiString(strings.durationDays, {
    count: Math.floor(hours / 24),
  });
};

/**
 * How long a case has waited in the queue.
 *
 * @param receivedAt - ISO time the case arrived.
 * @param now - Now, ms.
 * @param strings - Worklist copy.
 * @returns The span ({@link formatDuration}).
 */
export const formatWaiting = (
  receivedAt: string,
  now: number,
  strings: Pick<
    WorklistStrings,
    "durationMinutes" | "durationHours" | "durationDays"
  >,
): string => formatDuration(now - Date.parse(receivedAt), strings);

/**
 * A study description to read: one written in capitals and longer than `sentenceCase.fromLength`
 * goes to sentence case, the words of `sentenceCase.keepWords` keeping their capitals; any other
 * description is returned as it is.
 *
 * @param text - The description.
 * @param rule - The rule (default: `config.yaml` → `sentenceCase`).
 * @returns The description to show.
 */
export const readableDescription = (
  text: string,
  rule = WORKLIST_CONFIG.sentenceCase,
): string => {
  if (
    text.length <= rule.fromLength ||
    text !== text.toUpperCase() ||
    text === text.toLowerCase()
  )
    return text;
  const kept = new Set(rule.keepWords.map((word) => word.toUpperCase()));
  const lowered = text
    .split(" ")
    .map((word) => (kept.has(word) ? word : word.toLowerCase()))
    .join(" ");
  return lowered.charAt(0).toUpperCase() + lowered.slice(1);
};

/**
 * The study line of a case: its region, then its description, joined by a middle dot. The region
 * is left out when the description already names it, so a reader never reads it twice.
 *
 * @param region - The region's label, e.g. `Lumbar`.
 * @param description - The study description, already readable.
 * @returns `Lumbar · MRI WO contrast`, or the description alone when it contains the region.
 */
export const formatStudyLine = (region: string, description: string): string =>
  description.toLowerCase().includes(region.toLowerCase())
    ? description
    : [region, description].filter(Boolean).join(" · ");
