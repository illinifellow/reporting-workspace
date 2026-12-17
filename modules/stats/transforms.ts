/**
 * Pure transforms from the stats answers to what the charts draw: calendar weeks and their colour
 * steps, time and value ticks, the pace curves, rates per 100 cases with their thin-data rules, the
 * day's stretches on a clock axis, the kept share of the draft, and the number formats the screen
 * prints, and the rest-and-rhythm summary. No React, no store: every chart component takes their output.
 */
import {
  STATS_CONFIG,
  type StatsRange,
  type StatsSection,
} from "@/modules/stats/config";
import type {
  Bout,
  Break,
  DayStretches,
  StatsKind,
  StatsPace,
  StatsWindow,
} from "@/modules/stats/services";

/** Milliseconds in a minute. */
const MINUTE_MS = 60_000;

/** Milliseconds in a day. */
const DAY_MS = 86_400_000;

/** Colour steps of the calendar above "empty" (GitHub-style). */
export const STEP_COUNT = STATS_CONFIG.colourSteps;

/**
 * The local date of a moment in a zone.
 *
 * @param moment - The moment.
 * @param timeZone - IANA zone; the runtime's own when absent.
 * @returns `YYYY-MM-DD`.
 */
export const localDate = (moment: Date, timeZone?: string): string =>
  new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(moment);

/**
 * Shifts a local date.
 *
 * @param date - `YYYY-MM-DD`.
 * @param days - Days to add (negative goes back).
 * @returns The shifted `YYYY-MM-DD`.
 */
export const addDays = (date: string, days: number): string =>
  new Date(Date.parse(`${date}T00:00:00Z`) + days * DAY_MS)
    .toISOString()
    .slice(0, 10);

/**
 * ISO weekday of a local date.
 *
 * @param date - `YYYY-MM-DD`.
 * @returns 1 (Monday) … 7 (Sunday).
 */
export const isoWeekday = (date: string): number =>
  ((new Date(`${date}T00:00:00Z`).getUTCDay() + 6) % 7) + 1;

/**
 * Monday of the ISO week of a local date.
 *
 * @param date - `YYYY-MM-DD`.
 * @returns `YYYY-MM-DD` of that Monday.
 */
export const weekStartOf = (date: string): string =>
  addDays(date, 1 - isoWeekday(date));

/**
 * Days from one local date to another.
 *
 * @param from - Earlier `YYYY-MM-DD`.
 * @param to - Later `YYYY-MM-DD`.
 * @returns Whole days between them (0 for the same day).
 */
export const daysBetween = (from: string, to: string): number =>
  Math.round(
    (Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / DAY_MS,
  );

/**
 * A short day label.
 *
 * @param date - `YYYY-MM-DD`.
 * @param months - Month names, January first.
 * @returns E.g. `5 Nov`.
 */
export const shortDate = (date: string, months: string[]): string =>
  `${Number(date.slice(8, 10))} ${monthName(date, months)}`;

/**
 * The month name of a date.
 *
 * @param date - `YYYY-MM-DD`.
 * @param months - Month names, January first.
 * @returns The name.
 */
export const monthName = (date: string, months: string[]): string =>
  months[Number(date.slice(5, 7)) - 1];

/**
 * A duration as hours and minutes.
 *
 * @param ms - Milliseconds (negative counts as 0).
 * @returns `4 h 50 m`, `35 m`, or `0 m` under a minute.
 */
export const formatDuration = (ms: number): string => {
  const minutes = Math.round(Math.max(0, ms) / MINUTE_MS);
  const hours = Math.floor(minutes / 60);
  return hours > 0 ? `${hours} h ${minutes % 60} m` : `${minutes} m`;
};

/**
 * A duration as minutes with one decimal.
 *
 * @param ms - Milliseconds.
 * @returns E.g. `8.4`.
 */
export const formatMinutes = (ms: number): string =>
  (Math.max(0, ms) / MINUTE_MS).toFixed(1);

/**
 * Milliseconds as minutes.
 *
 * @param ms - Milliseconds.
 * @returns Minutes (fractional).
 */
export const toMinutes = (ms: number): number => ms / MINUTE_MS;

/**
 * Round axis ticks from 0 up to a value.
 *
 * @param max - Largest value to cover; 0 or less gives `[0, 1]`.
 * @param target - Wished number of intervals (`chart.valueTicks` in config by default).
 * @param integer - Whether ticks must be whole numbers (counts).
 * @returns Ascending ticks starting at 0; the last one is ≥ `max`.
 */
export const niceTicks = (
  max: number,
  target = 4,
  integer = false,
): number[] => {
  if (!(max > 0)) return [0, 1];
  const raw = max / target;
  const power = 10 ** Math.floor(Math.log10(raw));
  const found =
    [1, 2, 2.5, 5, 10].map((factor) => factor * power).find((s) => s >= raw) ??
    10 * power;
  const step = integer ? Math.max(1, Math.ceil(found)) : found;
  const count = Math.ceil(max / step - 1e-9);
  return Array.from({ length: count + 1 }, (_, index) =>
    Number((index * step).toPrecision(12)),
  );
};

/**
 * An axis number without float noise.
 *
 * @param value - The tick value.
 * @returns E.g. `0.3`, `12`, `2.5`.
 */
export const tickLabel = (value: number): string =>
  String(Number(value.toPrecision(6)));

/**
 * Colour step of a value between a floor and a ceiling.
 *
 * @param value - The value; 0 or less (or no data) is step 0.
 * @param min - Value of step 1.
 * @param max - Value of the top step.
 * @returns 0 (empty) … {@link STEP_COUNT}.
 */
export const stepOf = (value: number, min: number, max: number): number => {
  if (!(value > 0)) return 0;
  if (max <= min) return STEP_COUNT;
  const share = (value - min) / (max - min);
  return Math.min(STEP_COUNT, Math.max(1, Math.ceil(share * STEP_COUNT)));
};

/**
 * The median of numbers.
 *
 * @param values - Numbers in any order.
 * @returns The median, or 0 for none.
 */
export const median = (values: number[]): number => {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2
    ? sorted[middle]
    : (sorted[middle - 1] + sorted[middle]) / 2;
};

/** One day of the calendar. */
export interface CalendarCell {
  date: string;
  cases: number;
  activeMs: number;
  step: number;
  today: boolean;
}

/** The calendar: week columns (Monday first, `null` outside the window) and month labels. */
export interface Calendar {
  columns: (CalendarCell | null)[][];
  months: { column: number; label: string }[];
}

/**
 * Lays the window's days out as week columns.
 *
 * @param days - Worked days (others count as 0).
 * @param window - The window; its `to` is today.
 * @param months - Month names, January first.
 * @returns Columns of 7 cells and a month label at each column where a month starts (the first,
 *   partial month is named too unless the next name follows within two columns).
 */
export const buildCalendar = (
  days: { date: string; casesSigned: number; activeMs: number }[],
  window: Pick<StatsWindow, "from" | "to">,
  months: string[],
): Calendar => {
  const byDate = new Map(days.map((day) => [day.date, day]));
  const counts = days.map((day) => day.casesSigned).filter((n) => n > 0);
  const low = counts.length ? Math.min(...counts) : 0;
  const high = counts.length ? Math.max(...counts) : 0;
  const start = addDays(window.from, 1 - isoWeekday(window.from));
  const columns: (CalendarCell | null)[][] = [];
  const labels: Calendar["months"] = [];
  for (let monday = start; monday <= window.to; monday = addDays(monday, 7)) {
    const column: (CalendarCell | null)[] = [];
    for (let offset = 0; offset < 7; offset += 1) {
      const date = addDays(monday, offset);
      if (date < window.from || date > window.to) {
        column.push(null);
        continue;
      }
      const day = byDate.get(date);
      const cases = day?.casesSigned ?? 0;
      column.push({
        date,
        cases,
        activeMs: day?.activeMs ?? 0,
        step: stepOf(cases, low, high),
        today: date === window.to,
      });
      if (date.endsWith("-01") || (columns.length === 0 && labels.length === 0))
        labels.push({ column: columns.length, label: monthName(date, months) });
    }
    columns.push(column);
  }
  return {
    columns,
    months: labels.filter(
      (month, index) =>
        index === labels.length - 1 ||
        labels[index + 1].column - month.column >= 2,
    ),
  };
};

/** One column of a column chart: its key (a date here), value and whether it is highlighted. */
export interface ColumnDatum {
  key: string;
  value: number;
  highlight: boolean;
}

/** A labelled tick of a date axis, by position in the series. */
export interface DateTick {
  index: number;
  label: string;
}

/**
 * Ticks of a date axis: month starts over long spans, the first date of each week (spaced to fit)
 * over short ones.
 *
 * @param dates - The series' dates in order.
 * @param months - Month names, January first.
 * @param most - Most ticks that fit.
 * @returns Ticks at positions in `dates`; over more than `longSpanDays` (config) month starts.
 */
export const dateTicks = (
  dates: string[],
  months: string[],
  most: number,
): DateTick[] => {
  if (dates.length === 0) return [];
  const long =
    daysBetween(dates[0], dates[dates.length - 1]) > STATS_CONFIG.longSpanDays;
  const ticks: DateTick[] = [];
  dates.forEach((date, index) => {
    const previous = dates[index - 1];
    if (long) {
      if (!previous || previous.slice(0, 7) !== date.slice(0, 7))
        ticks.push({ index, label: monthName(date, months) });
    } else if (
      !previous ||
      isoWeekday(date) < isoWeekday(previous) ||
      daysBetween(previous, date) >= 7
    )
      ticks.push({ index, label: shortDate(date, months) });
  });
  const stride = Math.ceil(ticks.length / Math.max(1, most));
  return ticks.filter((_, index) => index % stride === 0);
};

/**
 * Minutes since local midnight of a moment.
 *
 * @param iso - ISO timestamp.
 * @param timeZone - IANA zone.
 * @returns 0 … 1439.
 */
export const localMinutes = (iso: string, timeZone: string): number => {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone,
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(new Date(iso));
  const value = (type: string) =>
    Number(parts.find((part) => part.type === type)?.value ?? 0);
  return value("hour") * 60 + value("minute");
};

/**
 * A clock time from minutes since midnight.
 *
 * @param minutes - Minutes since midnight.
 * @returns `HH:MM`.
 */
export const clockLabel = (minutes: number): string => {
  const whole = Math.round(minutes);
  return `${String(Math.floor(whole / 60) % 24).padStart(2, "0")}:${String(whole % 60).padStart(2, "0")}`;
};

/** A stretch or a break on the day's clock axis (minutes since local midnight). */
export interface DaySegment {
  kind: "bout" | "break";
  from: number;
  to: number;
  /** Active time (bouts) or the break's length. */
  durationMs: number;
  reads: number;
}

/**
 * The day's stretches and breaks on a clock axis.
 *
 * @param bouts - Stretches in time order.
 * @param breaks - Breaks between them.
 * @param timeZone - The reader's zone.
 * @returns Segments in time order.
 */
export const daySegments = (
  bouts: Bout[],
  breaks: Break[],
  timeZone: string,
): DaySegment[] =>
  [
    ...bouts.map((bout) => ({
      kind: "bout" as const,
      from: localMinutes(bout.startedAt, timeZone),
      to: localMinutes(bout.endedAt, timeZone),
      durationMs: bout.activeMs,
      reads: bout.reads,
    })),
    ...breaks.map((pause) => ({
      kind: "break" as const,
      from: localMinutes(pause.startedAt, timeZone),
      to: localMinutes(pause.endedAt, timeZone),
      durationMs: pause.durationMs,
      reads: 0,
    })),
  ].sort((a, b) => a.from - b.from);

/**
 * The hour frame of a day chart: the configured working day, widened to every hour with data.
 *
 * @param startHour - Configured first hour.
 * @param endHour - Configured last hour.
 * @param minutes - Minutes since midnight that must fit.
 * @returns `[first hour, last hour]`.
 */
export const dayFrame = (
  startHour: number,
  endHour: number,
  minutes: number[],
): [number, number] => [
  Math.min(startHour, ...minutes.map((minute) => Math.floor(minute / 60))),
  Math.max(endHour, ...minutes.map((minute) => Math.ceil(minute / 60))),
];

/** A headline number against its baseline. */
export interface Comparison {
  value: number;
  baseline: number;
  /** `value − baseline`. */
  delta: number;
  /** Share of the meter `value` fills, and where the baseline mark sits (0 … 1). */
  fill: number;
  mark: number;
}

/**
 * Compares today's number with the baseline for a meter: the scale ends `meterHeadroom` (config)
 * past the larger.
 *
 * @param value - Today.
 * @param baseline - The 30-day median (0 = none).
 * @returns The comparison.
 */
export const compare = (value: number, baseline: number): Comparison => {
  const scale = Math.max(value, baseline) * STATS_CONFIG.meterHeadroom || 1;
  return {
    value,
    baseline,
    delta: value - baseline,
    fill: value / scale,
    mark: baseline / scale,
  };
};

/** A request of one kind for one key. */
export interface KindRequest {
  kind: StatsKind;
  key: string;
}

/**
 * The answers a sub-screen draws.
 *
 * @param section - Sub-screen.
 * @param range - Chosen period.
 * @param today - Today's local date.
 * @returns Kinds and keys to load.
 */
export const sectionRequests = (
  section: StatsSection,
  range: StatsRange,
  today: string,
): KindRequest[] =>
  section === "today"
    ? [
        { kind: "pace", key: "today" },
        { kind: "bouts", key: today },
      ]
    : [{ kind: section, key: range }];

/** A labelled tick of a numeric axis. */
export interface ValueTick {
  value: number;
  label: string;
}

/**
 * Ticks of the continuous-work axis (minutes), spaced per `minuteTicks` (config).
 *
 * @param end - Last minute.
 * @returns Ticks from 0 to `end`.
 */
export const minuteTicks = (end: number): ValueTick[] => {
  const { step, longStep, longAfter } = STATS_CONFIG.minuteTicks;
  const every = end > longAfter ? longStep : step;
  return Array.from({ length: Math.floor(end / every) + 1 }, (_, index) => ({
    value: index * every,
    label: String(index * every),
  }));
};

/**
 * Ticks of a clock axis every `hourTickEvery` (config) hours.
 *
 * @param first - First hour.
 * @param last - Last hour.
 * @returns Ticks at hour values labelled `HH:00`.
 */
export const hourTicks = (first: number, last: number): ValueTick[] => {
  const every = STATS_CONFIG.hourTickEvery;
  return Array.from(
    { length: Math.floor((last - first) / every) + 1 },
    (_, index) => {
      const hour = first + index * every;
      return { value: hour, label: clockLabel(hour * 60) };
    },
  );
};

/**
 * Whether a chart is drawn for a period.
 *
 * @param chart - Chart family in `chartRanges` (config).
 * @param range - The period.
 * @returns Whether the period is listed.
 */
export const drawnFor = (
  chart: keyof typeof STATS_CONFIG.chartRanges,
  range: StatsRange,
): boolean => STATS_CONFIG.chartRanges[chart].includes(range);

/**
 * Whether a bin has too few reads to carry a value label (it is drawn hollow).
 *
 * @param reads - Reads in the bin.
 * @returns Whether it is thin (`minBinReads` in config).
 */
export const isThin = (reads: number): boolean =>
  reads < STATS_CONFIG.minBinReads;

/**
 * Whether a period has enough reads for a rate (`minRateReads` in config); with fewer, plain counts.
 *
 * @param reads - Reads in the period.
 * @returns Whether a rate may be shown.
 */
export const rateAllowed = (reads: number): boolean =>
  reads >= STATS_CONFIG.minRateReads;

/**
 * Count per 100 reads.
 *
 * @param count - Events.
 * @param reads - Reads (0 gives 0).
 * @returns The rate.
 */
export const perHundred = (count: number, reads: number): number =>
  reads > 0 ? (count / reads) * 100 : 0;

/**
 * A share as a whole percentage.
 *
 * @param part - Part.
 * @param whole - Whole (0 gives 0).
 * @returns E.g. `72 %` as the number 72.
 */
export const percent = (part: number, whole: number): number =>
  whole > 0 ? Math.round((part / whole) * 100) : 0;

/**
 * Cases signed per hour of active reading.
 *
 * @param reads - Signed reads.
 * @param activeMs - Active time they took (0 gives 0).
 * @returns The rate, e.g. `7.2`.
 */
export const casesPerHour = (reads: number, activeMs: number): number =>
  activeMs > 0 ? reads / (activeMs / (60 * MINUTE_MS)) : 0;

/** A point of a line: x, y and whether its bin is thin. */
export interface CurvePoint {
  x: number;
  y: number;
  hollow?: boolean;
}

/**
 * Today's cumulative reads as a step line on the clock: flat until each sign, then one up, ending now.
 *
 * @param pace - `GET /api/stats/pace`.
 * @returns Points (minute, cases) from the frame start to now.
 */
export const paceSteps = (pace: StatsPace): CurvePoint[] => {
  const start = { x: pace.frame[0], y: 0 };
  const points: CurvePoint[] = [start];
  for (const sign of pace.today) {
    points.push({ x: sign.minute, y: sign.cases - 1 });
    points.push({ x: sign.minute, y: sign.cases });
  }
  const last = points[points.length - 1];
  points.push({ x: Math.max(last.x, pace.nowMinute), y: last.y });
  return points;
};

/**
 * The usual pace band (25th–75th percentile) and median line, up to the end of the frame.
 *
 * @param pace - `GET /api/stats/pace`.
 * @returns The band and the median points.
 */
export const paceBand = (pace: StatsPace) => ({
  band: pace.usual.map((step) => ({
    x: step.minute,
    low: step.p25,
    high: step.p75,
  })),
  median: pace.usual.map((step) => ({ x: step.minute, y: step.median })),
});

/**
 * Positions of a day or week series on a numeric x axis: days since the first key.
 *
 * @param keys - Dates in order.
 * @returns Key → x.
 */
export const dateX = (keys: string[]) => (key: string) =>
  keys.length ? daysBetween(keys[0], key) : 0;

/**
 * Labelled ticks of a day or week series on the numeric axis of {@link dateX}.
 *
 * @param keys - Dates in order.
 * @param months - Month names.
 * @param most - Most ticks that fit.
 * @returns Ticks with their x and label.
 */
export const seriesTicks = (
  keys: string[],
  months: string[],
  most: number,
): ValueTick[] => {
  const x = dateX(keys);
  return dateTicks(keys, months, most).map((tick) => ({
    value: x(keys[tick.index]),
    label: tick.label,
  }));
};

/**
 * Vertical positions of labels pushed apart so neighbours keep at least `gap` between them, never
 * onto a line. Labels whose wished y (their line's end, raised by the label offset) lie closer than
 * `gap` form a group; the group stacks upward from its highest wished y, keeping the lines' order,
 * so every label stands above all the group's lines. A label with no close neighbour stays.
 *
 * @param labels - Labels with their wished y.
 * @param gap - Smallest distance between two labels.
 * @returns y by label id.
 */
export const spreadLabels = (
  labels: { id: string; y: number }[],
  gap: number,
): Map<string, number> => {
  const topFirst = [...labels].sort((first, second) => first.y - second.y);
  const groups: { id: string; y: number }[][] = [];
  topFirst.forEach((label) => {
    const last = groups[groups.length - 1];
    if (last && label.y - last[last.length - 1].y < gap) last.push(label);
    else groups.push([label]);
  });
  return new Map(
    groups.flatMap((group) =>
      group.map((label, index) => [
        label.id,
        group[0].y - (group.length - 1 - index) * gap,
      ]),
    ),
  );
};

/** Rest and rhythm of a period, from its day stretches and hourly counts. */
export interface RestSummary {
  /** Worked days in the period. */
  days: number;
  /** Median over worked days of the longest stretch, in minutes. */
  longestMinutes: number;
  /** Worked days with a stretch of at least `longStretchMinutes`. */
  longDays: number;
  /** Median over worked days of breaks taken (stretches minus one). */
  breaks: number;
  /** Cases signed from `lateHour` on. */
  lateReads: number;
  /** All cases signed in the period. */
  reads: number;
}

/**
 * Sums up rest and rhythm: how long the reader goes without a break, how often, how many breaks a
 * day carries and how much is read late in the evening.
 *
 * @param days - Day stretches (minutes since local midnight); days without stretches are skipped.
 * @param hours - Cases signed per local hour, 24 entries.
 * @param lateHour - First late hour (default `lateHour` of the config).
 * @param longMinutes - Shortest long stretch (default `longStretchMinutes`).
 * @returns The summary; zeros when nothing was worked.
 */
export const restSummary = (
  days: DayStretches[],
  hours: number[],
  lateHour: number = STATS_CONFIG.lateHour,
  longMinutes: number = STATS_CONFIG.longStretchMinutes,
): RestSummary => {
  const worked = days.filter((day) => day.stretches.length > 0);
  const longest = worked.map((day) =>
    Math.max(...day.stretches.map((stretch) => stretch.to - stretch.from)),
  );
  return {
    days: worked.length,
    longestMinutes: worked.length ? median(longest) : 0,
    longDays: longest.filter((minutes) => minutes >= longMinutes).length,
    breaks: worked.length
      ? median(worked.map((day) => day.stretches.length - 1))
      : 0,
    lateReads: hours.slice(lateHour).reduce((total, count) => total + count, 0),
    reads: hours.reduce((total, count) => total + count, 0),
  };
};

/**
 * Columns of cases per hour of day, trimmed to the hours from the first to the last one with reads
 * (at least the configured day frame), late hours highlighted.
 *
 * @param hours - Cases signed per local hour, 24 entries.
 * @param lateHour - First late hour (default `lateHour` of the config).
 * @returns Columns keyed by the hour (`"7"` … `"23"`).
 */
export const hourColumns = (
  hours: number[],
  lateHour: number = STATS_CONFIG.lateHour,
): ColumnDatum[] => {
  const used = hours.flatMap((count, hour) => (count > 0 ? [hour] : []));
  const first = Math.min(STATS_CONFIG.dayStartHour, ...used);
  const last = Math.max(STATS_CONFIG.dayEndHour - 1, ...used);
  return hours.slice(first, last + 1).map((value, index) => ({
    key: String(first + index),
    value,
    highlight: first + index >= lateHour,
  }));
};
