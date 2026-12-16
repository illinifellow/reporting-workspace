/**
 * Shapes and calls of `GET /api/stats/*`: the reader's own statistics, read from the server's facts
 * and day roll-ups. Durations are milliseconds; dates are local `YYYY-MM-DD` in the reader's zone.
 */
import { apiRequest } from "@/modules/http";
import type { StatsRange } from "@/modules/stats/config";

/** The window a ranged answer covers (local dates, inclusive) and the zone it was cut in. */
export interface StatsWindow {
  from: string;
  to: string;
  timeZone: string;
}

/** A day's headline numbers. */
export interface DayFigures {
  casesSigned: number;
  activeMs: number;
  longestBoutMs: number;
  medianActiveMs: number;
}

/** `GET /api/stats/summary`: today against the median of the previous 30 worked days. */
export interface StatsSummary {
  range: StatsWindow;
  today: DayFigures & { date: string };
  /** `days` = worked days the median was taken over (0 when there are none). */
  baseline: DayFigures & { days: number };
  totals: {
    reads: number;
    activeMs: number;
    medianActiveMs: number;
    p90ActiveMs: number;
    medianWallMs: number;
    daysWorked: number;
  };
}

/** One day's roll-up. */
export interface DayRollup {
  date: string;
  casesSigned: number;
  activeMs: number;
  boutCount: number;
  longestBoutMs: number;
  breakCount: number;
  breakMs: number;
}

/** One ISO week (Monday date) of reads. */
export interface WeekRollup {
  weekStart: string;
  reads: number;
  medianActiveMs: number;
  activeMs: number;
  flagged: number;
}

/** `GET /api/stats/daily`: day roll-ups (worked days only) and weeks. */
export interface StatsDaily {
  range: StatsWindow;
  days: DayRollup[];
  weeks: WeekRollup[];
}

/** One weekday × hour cell (ISO weekday 1 Monday … 7 Sunday). */
export interface HeatmapCell {
  weekday: number;
  hour: number;
  reads: number;
  medianActiveMs: number;
}

/** `GET /api/stats/heatmap`. */
export interface StatsHeatmap {
  range: StatsWindow;
  cells: HeatmapCell[];
}

/** Speed in one local hour. */
export interface SpeedHour {
  hour: number;
  reads: number;
  medianActiveMs: number;
  p90ActiveMs: number;
}

/** `GET /api/stats/speed`: by hour and by the read's number within its stretch. */
export interface StatsSpeed {
  range: StatsWindow;
  byHour: SpeedHour[];
  byPosition: { position: number; reads: number; medianActiveMs: number }[];
}

/** Reads that started `fromMinute` … `fromMinute + bucketMinutes` into a stretch. */
export interface FatigueBucket {
  fromMinute: number;
  reads: number;
  medianActiveMs: number;
  flagged: number;
  reopened: number;
  lateralityFlags: number;
  validationFailures: number;
  aiSuggestionsAccepted: number;
  conflicts: number;
}

/** `GET /api/stats/fatigue`. */
export interface StatsFatigue {
  range: StatsWindow;
  bucketMinutes: number;
  buckets: FatigueBucket[];
}

/** One group of a factor. */
export interface FactorGroup {
  group: string;
  reads: number;
  medianActiveMs: number;
  p90ActiveMs: number;
}

/** Factors a case's time is split by. */
export const STATS_FACTORS = [
  "priors",
  "age",
  "region",
  "words",
  "keyImages",
] as const;

/** One factor. */
export type StatsFactor = (typeof STATS_FACTORS)[number];

/** `GET /api/stats/factors`. */
export type StatsFactors = { range: StatsWindow } & Record<
  StatsFactor,
  FactorGroup[]
>;

/** One stretch of work. */
export interface Bout {
  boutId: string | null;
  startedAt: string;
  endedAt: string;
  activeMs: number;
  reads: number;
}

/** A break between two stretches. */
export interface Break {
  startedAt: string;
  endedAt: string;
  durationMs: number;
}

/** `GET /api/stats/bouts`: one local day's stretches and breaks, in time order. */
export interface StatsBouts {
  date: string;
  timeZone: string;
  bouts: Bout[];
  breaks: Break[];
}

/** Every answer the screen keeps, by kind. */
export interface StatsData {
  summary: StatsSummary;
  daily: StatsDaily;
  heatmap: StatsHeatmap;
  speed: StatsSpeed;
  /** Speed of the typical period the Today screen compares against. */
  typicalSpeed: StatsSpeed;
  fatigue: StatsFatigue;
  factors: StatsFactors;
  bouts: StatsBouts;
}

/** One kind of answer. */
export type StatsKind = keyof StatsData;

/** Every kind, in a fixed order. */
export const STATS_KINDS: readonly StatsKind[] = [
  "summary",
  "daily",
  "heatmap",
  "speed",
  "typicalSpeed",
  "fatigue",
  "factors",
  "bouts",
];

/**
 * Reads one kind.
 *
 * @param kind - Answer kind; `typicalSpeed` reads `/api/stats/speed`.
 * @param key - The period (`today` … `6months`), or a local date for `bouts`.
 * @returns The parsed answer.
 * @throws ApiRequestError when the API refuses or the network fails.
 */
export const fetchStats = <TKind extends StatsKind>(
  kind: TKind,
  key: string,
): Promise<StatsData[TKind]> =>
  apiRequest<StatsData[TKind]>(
    kind === "bouts"
      ? `/api/stats/bouts?date=${encodeURIComponent(key)}`
      : `/api/stats/${kind === "typicalSpeed" ? "speed" : kind}?range=${encodeURIComponent(
          key as StatsRange,
        )}`,
  );
