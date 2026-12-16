/**
 * @file datetime — the one place a date or a time becomes text. Each format is named and declared
 * in `modules/datetime/config.yaml`; callers ask by name ({@link formatDateTime}), so the same
 * kind of date reads the same everywhere and a format changes in one line.
 *
 * A CALENDAR format prints the date written at the start of the value, the same in every timezone:
 * a study taken on 24 November reads 24 November in Chicago and in Berlin. An INSTANT format prints
 * the moment in the reader's timezone, or in the zone the caller names.
 */
import { z } from "zod";
import { parseConfig } from "@/config";
import rawDateTimeConfig from "@/modules/datetime/config.yaml";
import rawStrings from "@/modules/datetime/strings.yaml";
import {
  DEFAULT_LOCALE,
  defineStrings,
  type UiLocale,
} from "@/modules/i18n/strings";

const TWO = z.enum(["numeric", "2-digit"]);

/** `Intl.DateTimeFormat` options a format may set. */
const FIELDS_SCHEMA = z
  .object({
    weekday: z.enum(["long", "short", "narrow"]),
    year: TWO,
    month: z.enum(["numeric", "2-digit", "short", "long", "narrow"]),
    day: TWO,
    hour: TWO,
    minute: TWO,
    hourCycle: z.enum(["h11", "h12", "h23", "h24"]),
    dateStyle: z.enum(["full", "long", "medium", "short"]),
    timeStyle: z.enum(["full", "long", "medium", "short"]),
    timeZoneName: z.enum(["short", "long", "shortOffset", "longOffset"]),
  })
  .partial()
  .strict();

/** The validated configuration. */
export const DATETIME_CONFIG = parseConfig(
  z
    .object({
      formats: z.record(
        z.string(),
        z
          .object({
            kind: z.enum(["calendar", "instant"]),
            localeCode: z.string().min(2).optional(),
            fields: FIELDS_SCHEMA,
          })
          .strict()
          .refine(
            ({ kind, fields }) =>
              kind === "instant" ||
              (!fields.hour &&
                !fields.minute &&
                !fields.timeStyle &&
                !fields.timeZoneName),
            "a calendar format prints no time",
          ),
      ),
    })
    .strict(),
  rawDateTimeConfig,
  "modules/datetime/config.yaml",
);

/** A format's name. */
export type DateTimeFormatName = string;

const resolveDateTimeStrings = defineStrings<{ localeCode: string }>(
  rawStrings,
  "modules/datetime/strings.yaml",
);

/** Calendar dates are printed in UTC, where their midnight is the date itself. */
const CALENDAR_ZONE = "UTC";

/** A calendar date. */
export interface CalendarDate {
  year: number;
  month: number;
  day: number;
}

/**
 * Reads the date written at the start of a value: `2023-01-18`, `2026-11-24T00:00:00Z` (the rest is
 * not read) or `20230118`.
 *
 * @param value - The value; absent or empty gives `null`.
 * @returns The date, or `null` when none is written or it does not exist (`2026-02-30`).
 */
export const readCalendarDate = (
  value: string | null | undefined,
): CalendarDate | null => {
  const parts = /^(\d{4})-?(\d{2})-?(\d{2})/.exec(value?.trim() ?? "");
  if (!parts) return null;
  const [year, month, day] = parts.slice(1).map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));
  return date.getUTCFullYear() === year &&
    date.getUTCMonth() === month - 1 &&
    date.getUTCDate() === day
    ? { year, month, day }
    : null;
};

/** Built formatters, kept: building one costs far more than using it. */
const formatters = new Map<string, Intl.DateTimeFormat>();

/**
 * @param name - The format.
 * @param localeCode - BCP 47 locale.
 * @param timeZone - Zone of an instant; the reader's when absent.
 * @returns The kept formatter.
 * @throws When the format is not declared.
 */
const formatterOf = (
  name: DateTimeFormatName,
  localeCode: string,
  timeZone: string | undefined,
): Intl.DateTimeFormat => {
  const key = `${name}|${localeCode}|${timeZone ?? ""}`;
  const kept = formatters.get(key);
  if (kept) return kept;
  const format = DATETIME_CONFIG.formats[name];
  if (!format)
    throw new Error(
      `[datetime] modules/datetime/config.yaml declares no format "${name}"`,
    );
  const formatter = new Intl.DateTimeFormat(format.localeCode ?? localeCode, {
    ...format.fields,
    timeZone: format.kind === "calendar" ? CALENDAR_ZONE : timeZone,
  });
  formatters.set(key, formatter);
  return formatter;
};

/**
 * Prints a date or a time in a declared format.
 *
 * @param value - For a calendar format, a string starting with a date; for an instant, an ISO date
 *   and time, a `Date` or epoch ms. Absent or empty gives `""`.
 * @param name - The format, one of `modules/datetime/config.yaml`.
 * @param options.locale - The interface language; the default one when absent.
 * @param options.timeZone - The zone an instant is printed in; the reader's when absent.
 * @returns The text, or `""` when the value holds nothing the format can read, so the caller shows
 *   its own empty state, never "Invalid Date".
 * @throws When the format is not declared.
 */
export const formatDateTime = (
  value: string | number | Date | null | undefined,
  name: DateTimeFormatName,
  {
    locale = DEFAULT_LOCALE,
    timeZone,
  }: { locale?: UiLocale; timeZone?: string } = {},
): string => {
  const formatter = formatterOf(
    name,
    resolveDateTimeStrings(locale).localeCode,
    timeZone,
  );
  if (value === null || value === undefined || value === "") return "";
  if (DATETIME_CONFIG.formats[name].kind === "calendar") {
    const date = typeof value === "string" ? readCalendarDate(value) : null;
    return date
      ? formatter.format(Date.UTC(date.year, date.month - 1, date.day))
      : "";
  }
  const instant = value instanceof Date ? value : new Date(value);
  return Number.isNaN(instant.getTime()) ? "" : formatter.format(instant);
};
