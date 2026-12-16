/**
 * Pure transforms from the stats answers to what the charts draw: calendar weeks, heat cells and
 * their colour steps, working-day columns, time ticks, fatigue rates, the day's stretches on a clock
 * axis, factor groups in reading order, and the number formats the screen prints. No React, no
 * store: every chart component takes their output.
 */
import {
  STATS_CONFIG,
  type StatsRange,
  type StatsSection,
} from "@/modules/stats/config";
import type {
  Bout,
  Break,
  DayRollup,
  FactorGroup,
  FatigueBucket,
  HeatmapCell,
  SpeedHour,
  StatsFactor,
  StatsKind,
  StatsWindow,
  WeekRollup,
} from "@/modules/stats/services";

/** Milliseconds in a minute. */
const MINUTE_MS = 60_000;

/** Milliseconds in a day. */
const DAY_MS = 86_400_000;

/** Colour steps of the calendar and the heat map above "empty" (GitHub-style). */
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
  days: DayRollup[],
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

/** One cell of the weekday × hour map. */
export interface HeatCell extends HeatmapCell {
  step: number;
}

/** The heat map: weekday rows, hour columns, cells by `weekday:hour`. */
export interface Heatmap {
  weekdays: number[];
  hours: number[];
  cells: Map<string, HeatCell>;
}

/**
 * Lays the weekday × hour cells out, coloured by median time per case (faster lighter).
 *
 * @param cells - Cells with reads.
 * @returns Rows Monday–Friday plus any weekend day with reads, the hours from the first to the last
 *   hour with reads, and each cell's step (1 fastest … 4 slowest; absent = no reads).
 */
export const buildHeatmap = (cells: HeatmapCell[]): Heatmap => {
  const read = cells.filter((cell) => cell.reads > 0);
  const values = read.map((cell) => cell.medianActiveMs);
  const low = values.length ? Math.min(...values) : 0;
  const high = values.length ? Math.max(...values) : 0;
  const weekdays = [1, 2, 3, 4, 5, 6, 7].filter(
    (day) => day <= 5 || read.some((cell) => cell.weekday === day),
  );
  const hourList = read.map((cell) => cell.hour);
  const [emptyFirst, emptyLast] = STATS_CONFIG.emptyHeatmapHours;
  const first = hourList.length ? Math.min(...hourList) : emptyFirst;
  const last = hourList.length ? Math.max(...hourList) : emptyLast;
  const hours = Array.from(
    { length: last - first + 1 },
    (_, index) => first + index,
  );
  return {
    weekdays,
    hours,
    cells: new Map(
      read.map((cell) => [
        `${cell.weekday}:${cell.hour}`,
        {
          ...cell,
          step: low === high ? 2 : stepOf(cell.medianActiveMs, low, high),
        },
      ]),
    ),
  };
};

/** One column of a column chart: its key (a date here), value and whether it is highlighted. */
export interface ColumnDatum {
  key: string;
  value: number;
  highlight: boolean;
}

/**
 * The last worked days, oldest first.
 *
 * @param days - Day roll-ups in date order.
 * @param today - Today's local date.
 * @param limit - Most columns.
 * @returns Columns keyed by date (today highlighted) and the median cases of the days before
 *   today (0 when there are none).
 */
export const workingDayBars = (
  days: DayRollup[],
  today: string,
  limit: number,
): { bars: ColumnDatum[]; median: number } => {
  const bars = days
    .filter((day) => day.casesSigned > 0)
    .slice(-limit)
    .map((day) => ({
      key: day.date,
      value: day.casesSigned,
      highlight: day.date === today,
    }));
  return {
    bars,
    median: median(
      bars.filter((bar) => !bar.highlight).map((bar) => bar.value),
    ),
  };
};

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

/** Flags the fatigue chart stacks, bottom first. */
export const FATIGUE_FLAGS = ["reopened", "laterality", "validation"] as const;

/** One flag kind. */
export type FatigueFlag = (typeof FATIGUE_FLAGS)[number];

/** One fatigue bucket as drawn. */
export interface FatiguePoint {
  fromMinute: number;
  toMinute: number;
  reads: number;
  /** Median minutes per case. */
  minutes: number;
  /** Flags per 100 cases. */
  rates: Record<FatigueFlag, number>;
}

/**
 * Fatigue buckets as minutes per case and flags per 100 cases.
 *
 * @param buckets - Buckets in minute order.
 * @param bucketMinutes - Bucket width.
 * @returns Buckets with reads only.
 */
export const fatiguePoints = (
  buckets: FatigueBucket[],
  bucketMinutes: number,
): FatiguePoint[] =>
  buckets
    .filter((bucket) => bucket.reads > 0)
    .map((bucket) => ({
      fromMinute: bucket.fromMinute,
      toMinute: bucket.fromMinute + bucketMinutes,
      reads: bucket.reads,
      minutes: toMinutes(bucket.medianActiveMs),
      rates: {
        reopened: (bucket.reopened / bucket.reads) * 100,
        laterality: (bucket.lateralityFlags / bucket.reads) * 100,
        validation: (bucket.validationFailures / bucket.reads) * 100,
      },
    }));

/** One hour of the speed curve. */
export interface SpeedPoint {
  hour: number;
  minutes: number;
  p90Minutes: number;
  reads: number;
}

/**
 * The speed curve of a period.
 *
 * @param byHour - Hours with reads.
 * @returns Points in hour order, minutes per case.
 */
export const speedPoints = (byHour: SpeedHour[]): SpeedPoint[] =>
  byHour
    .filter((hour) => hour.reads > 0)
    .sort((a, b) => a.hour - b.hour)
    .map((hour) => ({
      hour: hour.hour,
      minutes: toMinutes(hour.medianActiveMs),
      p90Minutes: toMinutes(hour.p90ActiveMs),
      reads: hour.reads,
    }));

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

/** Reading order of each factor's groups; unknown groups follow in their own order. */
const FACTOR_ORDER: Record<StatsFactor, string[]> = {
  priors: ["0", "1", "2", "3+"],
  age: ["<40", "40-59", "60-74", "75+"],
  region: ["cervical", "lumbar"],
  words: ["<200", "200-299", "300+"],
  keyImages: ["0", "1-2", "3+"],
};

/**
 * A factor's groups in reading order.
 *
 * @param factor - The factor.
 * @param groups - Groups as the API sent them.
 * @returns The groups, known ones first in their natural order.
 */
export const orderGroups = (
  factor: StatsFactor,
  groups: FactorGroup[],
): FactorGroup[] => {
  const order = FACTOR_ORDER[factor];
  const rank = (group: string) => {
    const index = order.indexOf(group);
    return index < 0 ? order.length : index;
  };
  return [...groups].sort((a, b) => rank(a.group) - rank(b.group));
};

/** One week of the weekly trend. */
export interface WeekPoint {
  weekStart: string;
  reads: number;
  minutes: number;
}

/**
 * The weekly trend.
 *
 * @param weeks - Weeks in order.
 * @returns Points with median minutes per case.
 */
export const weekPoints = (weeks: WeekRollup[]): WeekPoint[] =>
  weeks.map((week) => ({
    weekStart: week.weekStart,
    reads: week.reads,
    minutes: toMinutes(week.medianActiveMs),
  }));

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
 * @param typicalRange - Period of the typical day.
 * @returns Kinds and keys to load.
 */
export const sectionRequests = (
  section: StatsSection,
  range: StatsRange,
  today: string,
  typicalRange: StatsRange,
): KindRequest[] => {
  switch (section) {
    case "overview":
      return [
        { kind: "summary", key: range },
        { kind: "daily", key: range },
        { kind: "heatmap", key: range },
      ];
    case "fatigue":
      return [{ kind: "fatigue", key: range }];
    case "today":
      return [
        { kind: "summary", key: "today" },
        { kind: "bouts", key: today },
        { kind: "speed", key: "today" },
        { kind: "typicalSpeed", key: typicalRange },
      ];
    case "slower":
      return [
        { kind: "factors", key: range },
        { kind: "daily", key: range },
      ];
  }
};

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
