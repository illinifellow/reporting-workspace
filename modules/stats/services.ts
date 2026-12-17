/**
 * Shapes and calls of `GET /api/stats/*`: the reader's own statistics, read from the server's facts
 * and day roll-ups. Durations are milliseconds; dates are local `YYYY-MM-DD` in the reader's zone.
 */
import { apiRequest } from "@/modules/http";
import type { StatsRange } from "@/modules/stats/config";
import type { SecondLookKind } from "@/modules/stats/shared";

/** The window a ranged answer covers (local dates, inclusive) and the zone it was cut in. */
export interface StatsWindow {
  from: string;
  to: string;
  timeZone: string;
}

/** How a period is cut on a time axis. */
export type PeriodStep = "day" | "week";

/** `GET /api/stats/pace`: today's cumulative reads against the usual band, and today's figures. */
export interface StatsPace {
  range: StatsWindow;
  /** Minutes since local midnight now, and the clock frame of the curves. */
  nowMinute: number;
  frame: [number, number];
  /** Worked days the usual band is taken from. */
  baselineDays: number;
  usual: { minute: number; p25: number; median: number; p75: number }[];
  /** Today's signs: the minute of each and the cases signed by then. */
  today: { minute: number; cases: number }[];
  figures: {
    cases: number;
    usualCases: number;
    activeMs: number;
    usualActiveMs: number;
    medianActiveMs: number;
    usualMedianActiveMs: number;
    /** Length of the stretch in progress (0 = on a break). */
    stretchMs: number;
  };
}

/** Spread of active time of a group of reads. */
export interface Spread {
  reads: number;
  p25Ms: number;
  medianMs: number;
  p75Ms: number;
}

/** Reads by minutes of continuous work. */
export interface StretchBucket {
  fromMinute: number;
  reads: number;
  medianActiveMs: number;
  secondLooks: number;
}

/** `GET /api/stats/speed`. */
export interface StatsSpeed {
  range: StatsWindow;
  step: PeriodStep;
  /** Median actual and expected active time per day or week (`null` = no case-mix model yet). */
  series: {
    key: string;
    reads: number;
    medianActiveMs: number;
    medianExpectedMs: number | null;
  }[];
  byHour: (Spread & { hour: number })[];
  bucketMinutes: number;
  byStretch: StretchBucket[];
  sittings: {
    reads: number;
    oneSitting: number;
    one: Spread;
    interrupted: Spread;
    /** Extra active time of an interrupted read inside the same case mix (`null` = no pair). */
    costMs: number | null;
    medianIdleMs: number;
  };
  /** Active time per read by region, to the 90th percentile (the time nine reads in ten stay within). */
  byRegion: {
    region: string;
    reads: number;
    p25Ms: number;
    medianMs: number;
    p90Ms: number;
  }[];
  /** Reads opened, left unsigned (for other cases or over a break) and signed on a return. */
  setAside: {
    reads: number;
    setAside: number;
    forOtherCases: number;
    overBreak: number;
    /** Median time away from a set-aside read between its open and its Sign. */
    medianAwayMs: number;
  };
  /** Cases per active hour: the period, the reader's history before it, and each step. */
  perHour: {
    reads: number;
    activeMs: number;
    usual: { reads: number; activeMs: number };
    steps: { key: string; reads: number; activeMs: number }[];
  };
}

export { SECOND_LOOK_KINDS, type SecondLookKind } from "@/modules/stats/shared";

/** `GET /api/stats/secondlooks`. */
export interface StatsSecondLooks {
  range: StatsWindow;
  step: PeriodStep;
  reads: number;
  /** Reads with at least one second look. */
  flagged: number;
  steps: { key: string; reads: number; flagged: number }[];
  /** Kinds, largest first. */
  kinds: { kind: SecondLookKind; count: number }[];
  bucketMinutes: number;
  byStretch: StretchBucket[];
}

/** Words of the prefilled draft and how many survived to the signature. */
export interface DraftTotal {
  reads: number;
  prefilled: number;
  kept: number;
}

/** `GET /api/stats/reporting`. */
export interface StatsReporting {
  range: StatsWindow;
  step: PeriodStep;
  reads: number;
  draft: DraftTotal & {
    steps: (DraftTotal & { key: string })[];
    regions: (DraftTotal & { region: string })[];
    suggestionsAccepted: number;
  };
  /** Minutes a factor level adds against the typical case, largest first. */
  factors: { factor: string; level: string; reads: number; deltaMs: number }[];
  slowest: {
    caseId: string | null;
    date: string;
    region: string;
    priors: number;
    activeMs: number;
    sittings: number;
  }[];
  priors: {
    withPriors: number;
    opened: number;
    steps: { key: string; withPriors: number; opened: number }[];
  };
}

/** One day's work stretches on the clock. */
export interface DayStretches {
  date: string;
  stretches: { from: number; to: number; reads: number; activeMs: number }[];
}

/** `GET /api/stats/workload`. */
export interface StatsWorkload {
  range: StatsWindow;
  days: DayStretches[];
  /** Roll-ups of worked days. */
  rollups: { date: string; casesSigned: number; activeMs: number }[];
  weeks: { key: string; reads: number; activeMs: number }[];
  /** Cases signed in each local hour, index 0–23. */
  hours: number[];
}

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
  pace: StatsPace;
  bouts: StatsBouts;
  speed: StatsSpeed;
  secondlooks: StatsSecondLooks;
  reporting: StatsReporting;
  workload: StatsWorkload;
}

/** One kind of answer. */
export type StatsKind = keyof StatsData;

/** Every kind, in a fixed order. */
export const STATS_KINDS: readonly StatsKind[] = [
  "pace",
  "bouts",
  "speed",
  "secondlooks",
  "reporting",
  "workload",
];

/**
 * Reads one kind.
 *
 * @param kind - Answer kind.
 * @param key - The period (`today` … `6months`), or a local date for `bouts`; `pace` is always today.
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
      : kind === "pace"
        ? "/api/stats/pace"
        : `/api/stats/${kind}?range=${encodeURIComponent(key as StatsRange)}`,
  );
