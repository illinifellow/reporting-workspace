/**
 * The statistics metrics, computed from read facts in memory (six months are a few thousand rows):
 * percentiles, expected minutes from the reader's own case mix, speed by period, hour and stretch
 * length, sittings, second looks, the share of the prefilled draft kept, what adds minutes, the
 * slowest reads, priors opened, the pace of a day against the usual one, the shape of the days, minutes
 * per case by region (to the 90th percentile), cases per active hour and cases set aside and finished later.
 * Pure: the service loads the rows and passes them in.
 */

/** Milliseconds in a minute. */
const MINUTE_MS = 60_000;

/** The facts of one read the metrics use. */
export interface ReadRow {
  caseId: string | null;
  openedAt: Date;
  signedAt: Date;
  localDate: string;
  localHour: number;
  minutesIntoBout: number;
  boutId: string | null;
  activeMs: number;
  wallMs: number;
  intervalCount: number;
  priorsCount: number;
  ageBand: string;
  region: string;
  reopenedDuringHold: boolean;
  lateralityFlags: number;
  validationFailures: number;
  conflicts: number;
  aiSuggestionsAccepted: number;
  prefillWordCount: number;
  prefillKeptWords: number;
  findingLevels: number;
  priorsViewed: number;
}

/** Spread of a group of durations: reads, 25th percentile, median, 75th percentile (ms). */
export interface Spread {
  reads: number;
  p25Ms: number;
  medianMs: number;
  p75Ms: number;
}

/**
 * A quantile with linear interpolation.
 *
 * @param values - Numbers in any order.
 * @param q - 0 … 1.
 * @returns The quantile, or 0 for none.
 */
export const quantile = (values: number[], q: number): number => {
  if (!values.length) return 0;
  const sorted = [...values].sort((first, second) => first - second);
  const position = (sorted.length - 1) * q;
  const below = Math.floor(position);
  const above = Math.min(sorted.length - 1, below + 1);
  return sorted[below] + (sorted[above] - sorted[below]) * (position - below);
};

/**
 * The median.
 *
 * @param values - Numbers.
 * @returns The median, or 0 for none.
 */
export const median = (values: number[]): number => quantile(values, 0.5);

/**
 * Spread of durations.
 *
 * @param values - Durations (ms).
 * @returns Count and quartiles.
 */
export const spreadOf = (values: number[]): Spread => ({
  reads: values.length,
  p25Ms: quantile(values, 0.25),
  medianMs: median(values),
  p75Ms: quantile(values, 0.75),
});

/**
 * Groups items by a key, keeping first-seen order.
 *
 * @param items - Items.
 * @param keyOf - Key of an item.
 * @returns Map of key → items.
 */
const groupBy = <TItem>(items: TItem[], keyOf: (item: TItem) => string) => {
  const groups = new Map<string, TItem[]>();
  for (const item of items) {
    const key = keyOf(item);
    const group = groups.get(key);
    if (group) group.push(item);
    else groups.set(key, [item]);
  }
  return groups;
};

/** Priors group of the case-mix strata: `0`, `1`, `2+`. */
const priorsStratum = (read: ReadRow) =>
  read.priorsCount >= 2 ? "2+" : String(read.priorsCount);

/** Age group of the case-mix strata: under 60 or 60 and over. */
const ageStratum = (read: ReadRow) =>
  read.ageBand === "<40" || read.ageBand === "40-59" ? "<60" : "60+";

/**
 * Expected active time of a read: the reader's own median for its stratum (region × priors 0/1/2+ ×
 * age under 60/60+), falling back to region × priors when the stratum has fewer than `minReads`.
 *
 * @param history - Reads the medians are taken from.
 * @param minReads - Reads a stratum needs to stand on its own.
 * @returns Read → expected ms, or `null` when even the fallback has fewer than `minReads`.
 */
export const expectedModel = (history: ReadRow[], minReads: number) => {
  const fine = (read: ReadRow) =>
    `${read.region}|${priorsStratum(read)}|${ageStratum(read)}`;
  const coarse = (read: ReadRow) => `${read.region}|${priorsStratum(read)}`;
  const medians = (keyOf: (read: ReadRow) => string) =>
    new Map(
      [...groupBy(history, keyOf)]
        .filter(([, reads]) => reads.length >= minReads)
        .map(([key, reads]) => [
          key,
          median(reads.map((read) => read.activeMs)),
        ]),
    );
  const fineMedians = medians(fine);
  const coarseMedians = medians(coarse);
  return (read: ReadRow): number | null =>
    fineMedians.get(fine(read)) ?? coarseMedians.get(coarse(read)) ?? null;
};

/**
 * Monday of the ISO week of a local date.
 *
 * @param date - `YYYY-MM-DD`.
 * @returns `YYYY-MM-DD` of that Monday.
 */
export const weekStart = (date: string): string => {
  const moment = new Date(`${date}T00:00:00Z`);
  const shift = (moment.getUTCDay() + 6) % 7;
  return new Date(moment.getTime() - shift * 86_400_000)
    .toISOString()
    .slice(0, 10);
};

/** How a period is cut on a time axis: by day or by ISO week. */
export type PeriodStep = "day" | "week";

/**
 * Key of a read on a time axis.
 *
 * @param date - Local date.
 * @param step - Day or week.
 * @returns The date itself, or its week's Monday.
 */
const stepKey = (date: string, step: PeriodStep) =>
  step === "day" ? date : weekStart(date);

/**
 * Median actual against median expected minutes per step.
 *
 * @param reads - Reads of the period.
 * @param expected - Expected-time model.
 * @param step - Day or week.
 * @returns Steps in order: reads, median active ms and median expected ms (`null` with no model).
 */
export const speedAgainstExpected = (
  reads: ReadRow[],
  expected: (read: ReadRow) => number | null,
  step: PeriodStep,
) =>
  [...groupBy(reads, (read) => stepKey(read.localDate, step))]
    .sort(([first], [second]) => first.localeCompare(second))
    .map(([key, group]) => {
      const expectations = group
        .map(expected)
        .filter((value): value is number => value !== null);
      return {
        key,
        reads: group.length,
        medianActiveMs: median(group.map((read) => read.activeMs)),
        medianExpectedMs: expectations.length ? median(expectations) : null,
      };
    });

/**
 * Active time per read by local hour.
 *
 * @param reads - Reads.
 * @returns Hours with reads, in order, each with its spread.
 */
export const speedByHour = (reads: ReadRow[]) =>
  [...groupBy(reads, (read) => String(read.localHour))]
    .map(([hour, group]) => ({
      hour: Number(hour),
      ...spreadOf(group.map((read) => read.activeMs)),
    }))
    .sort((first, second) => first.hour - second.hour);

export { SECOND_LOOK_KINDS, type SecondLookKind } from "@/modules/stats/shared";
import { SECOND_LOOK_KINDS, type SecondLookKind } from "@/modules/stats/shared";

/**
 * Kinds of second look a read carries: reopened during hold, Sign refused by a check, a laterality
 * remark open at Sign, a version conflict.
 *
 * @param read - The read.
 * @returns Its kinds (empty when the read needed none).
 */
export const secondLooksOf = (read: ReadRow): SecondLookKind[] =>
  SECOND_LOOK_KINDS.filter((kind) =>
    kind === "reopened"
      ? read.reopenedDuringHold
      : kind === "refused"
        ? read.validationFailures > 0
        : kind === "laterality"
          ? read.lateralityFlags > 0
          : read.conflicts > 0,
  );

/**
 * Reads, minutes and second looks by minutes of continuous work.
 *
 * @param reads - Reads.
 * @param bucketMinutes - Bucket width.
 * @returns Buckets with reads, in order: start minute, reads, median active ms, reads with a second look.
 */
export const byStretchLength = (reads: ReadRow[], bucketMinutes: number) =>
  [
    ...groupBy(reads, (read) =>
      String(Math.floor(read.minutesIntoBout / bucketMinutes) * bucketMinutes),
    ),
  ]
    .map(([fromMinute, group]) => ({
      fromMinute: Number(fromMinute),
      reads: group.length,
      medianActiveMs: median(group.map((read) => read.activeMs)),
      secondLooks: group.filter((read) => secondLooksOf(read).length).length,
    }))
    .sort((first, second) => first.fromMinute - second.fromMinute);

/**
 * Second looks of a period: totals, per step, and per kind (sorted, largest first).
 *
 * @param reads - Reads of the period.
 * @param step - Day or week.
 * @returns Totals, steps and kinds.
 */
export const secondLooks = (reads: ReadRow[], step: PeriodStep) => ({
  reads: reads.length,
  flagged: reads.filter((read) => secondLooksOf(read).length).length,
  steps: [...groupBy(reads, (read) => stepKey(read.localDate, step))]
    .sort(([first], [second]) => first.localeCompare(second))
    .map(([key, group]) => ({
      key,
      reads: group.length,
      flagged: group.filter((read) => secondLooksOf(read).length).length,
    })),
  kinds: SECOND_LOOK_KINDS.map((kind) => ({
    kind,
    count: reads.filter((read) => secondLooksOf(read).includes(kind)).length,
  })).sort((first, second) => second.count - first.count),
});

/**
 * Reads in one sitting against interrupted ones. The interruption cost compares the two inside each
 * expected-time stratum (weighted by interrupted reads), so heavy cases do not pass for interruptions.
 *
 * @param reads - Reads of the period.
 * @param stratumOf - Stratum key of a read (the expected-time model's input).
 * @returns Share in one sitting, the spread of each group, the cost per interrupted read (ms, `null`
 *   when no stratum has both) and the median wall time not spent reading (ms).
 */
export const sittings = (
  reads: ReadRow[],
  stratumOf: (read: ReadRow) => string,
) => {
  const one = reads.filter((read) => read.intervalCount <= 1);
  const interrupted = reads.filter((read) => read.intervalCount > 1);
  let weighted = 0;
  let weight = 0;
  for (const group of groupBy(reads, stratumOf).values()) {
    const single = group.filter((read) => read.intervalCount <= 1);
    const several = group.filter((read) => read.intervalCount > 1);
    if (!single.length || !several.length) continue;
    weighted +=
      (median(several.map((read) => read.activeMs)) -
        median(single.map((read) => read.activeMs))) *
      several.length;
    weight += several.length;
  }
  return {
    reads: reads.length,
    oneSitting: one.length,
    one: spreadOf(one.map((read) => read.activeMs)),
    interrupted: spreadOf(interrupted.map((read) => read.activeMs)),
    costMs: weight ? weighted / weight : null,
    medianIdleMs: median(
      reads.map((read) => Math.max(0, read.wallMs - read.activeMs)),
    ),
  };
};

/**
 * Case-mix stratum of a read (region × priors 0/1/2+ × age under 60/60+).
 *
 * @param read - The read.
 * @returns The stratum key.
 */
export const stratumOf = (read: ReadRow): string =>
  `${read.region}|${priorsStratum(read)}|${ageStratum(read)}`;

/**
 * Share of the prefilled draft kept at Sign: overall, per step and per region. Reads without a
 * prefilled draft are left out.
 *
 * @param reads - Reads of the period.
 * @param step - Day or week.
 * @returns Words prefilled and kept, overall, per step and per region; AI suggestions applied.
 */
export const draftKept = (reads: ReadRow[], step: PeriodStep) => {
  const drafted = reads.filter((read) => read.prefillWordCount > 0);
  const total = (group: ReadRow[]) => ({
    reads: group.length,
    prefilled: group.reduce((sum, read) => sum + read.prefillWordCount, 0),
    kept: group.reduce((sum, read) => sum + read.prefillKeptWords, 0),
  });
  return {
    ...total(drafted),
    steps: [...groupBy(drafted, (read) => stepKey(read.localDate, step))]
      .sort(([first], [second]) => first.localeCompare(second))
      .map(([key, group]) => ({ key, ...total(group) })),
    regions: [...groupBy(drafted, (read) => read.region)]
      .sort(([first], [second]) => first.localeCompare(second))
      .map(([region, group]) => ({ region, ...total(group) })),
    suggestionsAccepted: reads.reduce(
      (sum, read) => sum + read.aiSuggestionsAccepted,
      0,
    ),
  };
};

/** Factors a read's time is compared by, each level against its reference level. */
const FACTORS: {
  factor: string;
  levelOf: (read: ReadRow) => string;
  reference: string;
}[] = [
  {
    factor: "priors",
    levelOf: (read) =>
      read.priorsCount >= 3 ? "3+" : String(read.priorsCount),
    reference: "0",
  },
  {
    factor: "age",
    levelOf: (read) => (ageStratum(read) === "<60" ? "<60" : read.ageBand),
    reference: "<60",
  },
  { factor: "region", levelOf: (read) => read.region, reference: "lumbar" },
  {
    factor: "findings",
    levelOf: (read) =>
      read.findingLevels >= 4 ? "4+" : String(read.findingLevels),
    reference: "0",
  },
];

/**
 * What adds minutes: each factor level's median active time minus its reference level's (0 priors,
 * under 60, lumbar, no levels with a finding), sorted by the difference, largest first.
 *
 * @param reads - Reads of the period.
 * @returns Rows of factor, level, reads and difference (ms); factors without reference reads are left out.
 */
export const factorDeltas = (reads: ReadRow[]) =>
  FACTORS.flatMap(({ factor, levelOf, reference }) => {
    const groups = groupBy(reads, levelOf);
    const base = groups.get(reference);
    if (!base) return [];
    const baseMs = median(base.map((read) => read.activeMs));
    return [...groups]
      .filter(([level]) => level !== reference)
      .map(([level, group]) => ({
        factor,
        level,
        reads: group.length,
        deltaMs: median(group.map((read) => read.activeMs)) - baseMs,
      }));
  }).sort((first, second) => second.deltaMs - first.deltaMs);

/**
 * The slowest reads of a period.
 *
 * @param reads - Reads.
 * @param count - How many.
 * @returns Reads by active time, slowest first.
 */
export const slowestReads = (reads: ReadRow[], count: number) =>
  [...reads]
    .sort((first, second) => second.activeMs - first.activeMs)
    .slice(0, count)
    .map((read) => ({
      caseId: read.caseId,
      date: read.localDate,
      region: read.region,
      priors: read.priorsCount,
      activeMs: read.activeMs,
      sittings: read.intervalCount,
    }));

/**
 * Priors opened: reads with priors where a viewer showed at least one, overall and per step.
 *
 * @param reads - Reads of the period.
 * @param step - Day or week.
 * @returns Reads with priors and how many of them opened one.
 */
export const priorsOpened = (reads: ReadRow[], step: PeriodStep) => {
  const withPriors = reads.filter((read) => read.priorsCount > 0);
  const total = (group: ReadRow[]) => ({
    withPriors: group.length,
    opened: group.filter((read) => read.priorsViewed > 0).length,
  });
  return {
    ...total(withPriors),
    steps: [...groupBy(withPriors, (read) => stepKey(read.localDate, step))]
      .sort(([first], [second]) => first.localeCompare(second))
      .map(([key, group]) => ({ key, ...total(group) })),
  };
};

/** Where a read falls on the clock of its day: open and sign minute since local midnight. */
export interface ClockedRead {
  read: ReadRow;
  openedMinute: number;
  signedMinute: number;
}

/**
 * Pace of a day against the usual one: cumulative signed reads and active time at each clock step,
 * today and as the 25th, 50th and 75th percentile over the baseline days.
 *
 * @param today - Today's reads with their clock minutes.
 * @param baseline - The baseline days' reads with their clock minutes.
 * @param stepMinutes - Clock step.
 * @param frame - First and last minute of the axis.
 * @returns Steps of the usual band and today's own steps up to the last read.
 */
export const paceCurves = (
  today: ClockedRead[],
  baseline: ClockedRead[],
  stepMinutes: number,
  frame: [number, number],
) => {
  const minutes: number[] = [];
  for (let minute = frame[0]; minute <= frame[1]; minute += stepMinutes)
    minutes.push(minute);
  const cumulative = (reads: ClockedRead[], minute: number) => {
    const signed = reads.filter((entry) => entry.signedMinute <= minute);
    return {
      cases: signed.length,
      activeMs: signed.reduce((sum, entry) => sum + entry.read.activeMs, 0),
    };
  };
  const days = [...groupBy(baseline, (entry) => entry.read.localDate).values()];
  return {
    days: days.length,
    usual: minutes.map((minute) => {
      const counts = days.map((day) => cumulative(day, minute).cases);
      return {
        minute,
        p25: quantile(counts, 0.25),
        median: median(counts),
        p75: quantile(counts, 0.75),
      };
    }),
    today: today
      .map((entry) => entry.signedMinute)
      .sort((first, second) => first - second)
      .map((minute, index) => ({ minute, cases: index + 1 })),
    /**
     * Cumulative figures at a minute.
     *
     * @param minute - Minutes since midnight.
     * @returns Today's cases and active time and the usual (median) ones.
     */
    at: (minute: number) => ({
      today: cumulative(today, minute),
      usualCases: median(days.map((day) => cumulative(day, minute).cases)),
      usualActiveMs: median(
        days.map((day) => cumulative(day, minute).activeMs),
      ),
    }),
  };
};

/**
 * Work stretches of each day from read facts: a stretch spans its reads' first open to last sign.
 *
 * @param reads - Reads with clock minutes.
 * @returns Days in order, each with its stretches in time order (start, end minute, reads, active ms).
 */
export const dayStretches = (reads: ClockedRead[]) =>
  [...groupBy(reads, (entry) => entry.read.localDate)]
    .sort(([first], [second]) => first.localeCompare(second))
    .map(([date, group]) => ({
      date,
      stretches: [
        ...groupBy(group, (entry) => entry.read.boutId ?? "none").values(),
      ]
        .map((stretch) => ({
          from: Math.min(...stretch.map((entry) => entry.openedMinute)),
          to: Math.max(...stretch.map((entry) => entry.signedMinute)),
          reads: stretch.length,
          activeMs: stretch.reduce(
            (sum, entry) => sum + entry.read.activeMs,
            0,
          ),
        }))
        .sort((first, second) => first.from - second.from),
    }));

/**
 * Weekly totals: reads and active time per ISO week.
 *
 * @param reads - Reads.
 * @returns Weeks in order.
 */
export const weeklyTotals = (reads: ReadRow[]) =>
  [...groupBy(reads, (read) => weekStart(read.localDate))]
    .sort(([first], [second]) => first.localeCompare(second))
    .map(([key, group]) => ({
      key,
      reads: group.length,
      activeMs: group.reduce((sum, read) => sum + read.activeMs, 0),
    }));

/**
 * Cases signed in each local hour of the day.
 *
 * @param reads - Reads.
 * @returns 24 counts, index = local hour of signing.
 */
export const hourCounts = (reads: ReadRow[]): number[] => {
  const counts = Array.from({ length: 24 }, () => 0);
  for (const read of reads) counts[read.localHour] += 1;
  return counts;
};

/**
 * Minutes in a duration.
 *
 * @param ms - Duration in milliseconds.
 * @returns The same duration in minutes, fractional.
 */
export const toMinutes = (ms: number) => ms / MINUTE_MS;

/** Active time per read by region: count, 25th percentile, median and 90th percentile (ms). */
export interface RegionSpread {
  region: string;
  reads: number;
  p25Ms: number;
  medianMs: number;
  p90Ms: number;
}

/**
 * Minutes per case by region, with the 90th percentile: the time nine reads in ten stay within.
 *
 * @param reads - Reads of the period.
 * @returns Regions with reads, in name order.
 */
export const speedByRegion = (reads: ReadRow[]): RegionSpread[] =>
  [...groupBy(reads, (read) => read.region)]
    .sort(([first], [second]) => first.localeCompare(second))
    .map(([region, group]) => {
      const values = group.map((read) => read.activeMs);
      return {
        region,
        reads: group.length,
        p25Ms: quantile(values, 0.25),
        medianMs: median(values),
        p90Ms: quantile(values, 0.9),
      };
    });

/**
 * Cases per active hour: signed reads and the active time they took, for the period, for the reader's
 * history before it (the usual rate) and per step.
 *
 * @param reads - Reads of the period.
 * @param earlier - Reads before the period the usual rate is taken from.
 * @param step - Day or week.
 * @returns Reads and active ms of the period, of the history and of each step in order.
 */
export const casesPerActiveHour = (
  reads: ReadRow[],
  earlier: ReadRow[],
  step: PeriodStep,
) => {
  const total = (group: ReadRow[]) => ({
    reads: group.length,
    activeMs: group.reduce((sum, read) => sum + read.activeMs, 0),
  });
  return {
    ...total(reads),
    usual: total(earlier),
    steps: [...groupBy(reads, (read) => stepKey(read.localDate, step))]
      .sort(([first], [second]) => first.localeCompare(second))
      .map(([key, group]) => ({ key, ...total(group) })),
  };
};

/**
 * Cases set aside and finished later: opened, left unsigned, then signed on a return. A read was set
 * aside when another read was signed between its open and its Sign (left for other cases), or when
 * the time away from it (open-to-Sign span minus active time) reaches a break (left over a break).
 *
 * @param reads - Reads of the period.
 * @param breakMs - Time away that counts as a break.
 * @returns Reads, set-aside reads, how many were left for other cases and how many over a break
 *   only, and the median time away of the set-aside reads (ms).
 */
export const setAside = (reads: ReadRow[], breakMs: number) => {
  const signs = reads
    .map((read) => read.signedAt.getTime())
    .sort((first, second) => first - second);
  /** Signs strictly before a moment (binary search). */
  const signedBefore = (moment: number) => {
    let low = 0;
    let high = signs.length;
    while (low < high) {
      const middle = (low + high) >> 1;
      if (signs[middle] < moment) low = middle + 1;
      else high = middle;
    }
    return low;
  };
  const awayOf = (read: ReadRow) => Math.max(0, read.wallMs - read.activeMs);
  const forOtherCases = reads.filter(
    (read) =>
      signedBefore(read.signedAt.getTime()) >
      signedBefore(read.openedAt.getTime() + 1),
  );
  const leftFor = new Set(forOtherCases);
  const overBreak = reads.filter(
    (read) => !leftFor.has(read) && awayOf(read) >= breakMs,
  );
  const all = [...forOtherCases, ...overBreak];
  return {
    reads: reads.length,
    setAside: all.length,
    forOtherCases: forOtherCases.length,
    overBreak: overBreak.length,
    medianAwayMs: median(all.map(awayOf)),
  };
};
