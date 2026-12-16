/**
 * Local calendar values of a moment in the radiologist's time zone.
 *
 * Statistics store local hour, weekday and date at insert (never at read), from the latest time zone
 * the browser reported (`users.timezone`), falling back to `stats.defaultTimezone`.
 */
import { SERVER_CONFIG } from "@/server/config";

/** Local calendar values of one moment. */
export interface LocalParts {
  /** `YYYY-MM-DD`. */
  date: string;
  /** 0–23. */
  hour: number;
  /** ISO weekday: 1 Monday … 7 Sunday. */
  weekday: number;
  /** Minutes since local midnight. */
  minuteOfDay: number;
}

/** ISO weekday numbers by short English name. */
const WEEKDAYS: Record<string, number> = {
  Mon: 1,
  Tue: 2,
  Wed: 3,
  Thu: 4,
  Fri: 5,
  Sat: 6,
  Sun: 7,
};

/**
 * A usable IANA time zone.
 *
 * @param timeZone - Zone reported by the browser, or null.
 * @returns The zone when the runtime knows it, else `stats.defaultTimezone`.
 */
export const resolveTimezone = (
  timeZone: string | null | undefined,
): string => {
  if (!timeZone) return SERVER_CONFIG.stats.defaultTimezone;
  try {
    new Intl.DateTimeFormat("en-US", { timeZone });
    return timeZone;
  } catch {
    return SERVER_CONFIG.stats.defaultTimezone;
  }
};

/**
 * Local date, hour, weekday and minute of a moment.
 *
 * @param moment - The moment.
 * @param timeZone - A zone accepted by {@link resolveTimezone}.
 * @returns Its local parts.
 */
export const localParts = (moment: Date, timeZone: string): LocalParts => {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat("en-US", {
      timeZone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      weekday: "short",
      hourCycle: "h23",
    })
      .formatToParts(moment)
      .map((part) => [part.type, part.value]),
  );
  const hour = Number(parts.hour) % 24;
  return {
    date: `${parts.year}-${parts.month}-${parts.day}`,
    hour,
    weekday: WEEKDAYS[parts.weekday] ?? 1,
    minuteOfDay: hour * 60 + Number(parts.minute),
  };
};

/**
 * Adds days to a calendar date.
 *
 * @param date - `YYYY-MM-DD`.
 * @param days - Days to add (negative to go back).
 * @returns The shifted `YYYY-MM-DD`.
 */
export const addDays = (date: string, days: number): string => {
  const moment = new Date(`${date}T00:00:00Z`);
  moment.setUTCDate(moment.getUTCDate() + days);
  return moment.toISOString().slice(0, 10);
};

/**
 * The UTC moment of a local wall-clock time.
 *
 * @param date - Local `YYYY-MM-DD`.
 * @param minuteOfDay - Minutes since local midnight.
 * @param timeZone - Zone.
 * @returns The moment (exact except inside a daylight-saving jump).
 */
export const localMoment = (
  date: string,
  minuteOfDay: number,
  timeZone: string,
): Date => {
  const guess = new Date(`${date}T00:00:00Z`).getTime() + minuteOfDay * 60_000;
  const seen = localParts(new Date(guess), timeZone);
  const seenMs =
    new Date(`${seen.date}T00:00:00Z`).getTime() + seen.minuteOfDay * 60_000;
  return new Date(guess - (seenMs - guess));
};

/**
 * Age band of a patient for the statistics.
 *
 * @param ageYears - Age in years.
 * @returns `<40`, `40-59`, `60-74` or `75+`.
 */
export const ageBandOf = (ageYears: number): string =>
  ageYears < 40
    ? "<40"
    : ageYears < 60
      ? "40-59"
      : ageYears < 75
        ? "60-74"
        : "75+";
