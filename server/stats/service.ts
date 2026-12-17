/**
 * Statistics reads: every answer comes from the read facts (`case_reads`, ranged by the
 * `(user_id, signed_at)` index) and the day roll-ups (`user_daily_stats`, primary key
 * `(user_id, date)`), never from raw reports. Six months are a few thousand rows, so the rows are
 * loaded once per answer and the metrics (`server/stats/metrics`) are computed in memory.
 */
import {
  and,
  asc,
  between,
  count,
  eq,
  gte,
  lte,
  sql,
  type SQL,
} from "drizzle-orm";
import { SERVER_CONFIG } from "@/server/config";
import type { Database } from "@/server/db";
import {
  caseReads,
  readingIntervals,
  userDailyStats,
} from "@/server/db/schema";
import { userTimezone } from "@/server/stats/facts";
import { addDays, localParts } from "@/server/stats/local";
import {
  byStretchLength,
  casesPerActiveHour,
  dayStretches,
  draftKept,
  expectedModel,
  factorDeltas,
  median,
  paceCurves,
  priorsOpened,
  secondLooks,
  setAside,
  sittings,
  slowestReads,
  speedAgainstExpected,
  speedByHour,
  speedByRegion,
  stratumOf,
  weeklyTotals,
  hourCounts,
  type ClockedRead,
  type PeriodStep,
  type ReadRow,
} from "@/server/stats/metrics";
import { STATS_RANGE_DAYS, type StatsRange } from "@/modules/stats/shared";

/** Ranges of the statistics screen and their length in days, shared with the screen. */
export const STATS_RANGES = STATS_RANGE_DAYS;

export type { StatsRange };

/** A resolved range: local dates (inclusive) and the zone. */
interface Window {
  from: string;
  to: string;
  timeZone: string;
}

/**
 * Resolves a range ending today (local).
 *
 * @param database - Database.
 * @param userId - User.
 * @param range - Range name.
 * @param now - Current time.
 * @returns First and last local date and the zone.
 */
const resolveWindow = async (
  database: Database,
  userId: string,
  range: StatsRange,
  now: Date,
): Promise<Window> => {
  const timeZone = await userTimezone(database, userId);
  const to = localParts(now, timeZone).date;
  return { from: addDays(to, -(STATS_RANGES[range] - 1)), to, timeZone };
};

/**
 * Filter of read facts in a window: the indexed `signed_at` range, then the local date.
 *
 * @param userId - User.
 * @param window - Window.
 * @returns The condition.
 */
const readsIn = (userId: string, window: Pick<Window, "from" | "to">): SQL =>
  and(
    eq(caseReads.userId, userId),
    gte(caseReads.signedAt, new Date(`${addDays(window.from, -1)}T00:00:00Z`)),
    lte(caseReads.signedAt, new Date(`${addDays(window.to, 2)}T00:00:00Z`)),
    between(caseReads.localDate, window.from, window.to),
  ) as SQL;

/**
 * Step of a period's time axis: days for today and a week, ISO weeks for a month and six months.
 *
 * @param range - Range.
 * @returns The step.
 */
const stepOf = (range: StatsRange): PeriodStep =>
  STATS_RANGES[range] <= 7 ? "day" : "week";

/**
 * Read facts of a window, with the clock minutes of their open and sign.
 *
 * @param database - Database.
 * @param userId - User.
 * @param window - Window.
 * @returns Clocked reads in sign order.
 */
const loadReads = async (
  database: Database,
  userId: string,
  window: Window,
): Promise<ClockedRead[]> => {
  const rows: ReadRow[] = await database
    .select({
      caseId: caseReads.caseId,
      openedAt: caseReads.openedAt,
      signedAt: caseReads.signedAt,
      localDate: caseReads.localDate,
      localHour: caseReads.localHour,
      minutesIntoBout: caseReads.minutesIntoBout,
      boutId: caseReads.boutId,
      activeMs: caseReads.activeMs,
      wallMs: caseReads.wallMs,
      intervalCount: caseReads.intervalCount,
      priorsCount: caseReads.priorsCount,
      ageBand: caseReads.ageBand,
      region: caseReads.region,
      reopenedDuringHold: caseReads.reopenedDuringHold,
      lateralityFlags: caseReads.lateralityFlags,
      validationFailures: caseReads.validationFailures,
      conflicts: caseReads.conflicts,
      aiSuggestionsAccepted: caseReads.aiSuggestionsAccepted,
      prefillWordCount: caseReads.prefillWordCount,
      prefillKeptWords: caseReads.prefillKeptWords,
      findingLevels: caseReads.findingLevels,
      priorsViewed: caseReads.priorsViewed,
    })
    .from(caseReads)
    .where(readsIn(userId, window))
    .orderBy(asc(caseReads.signedAt));
  return rows.map((read) => ({
    read,
    openedMinute:
      localParts(read.openedAt, window.timeZone).date === read.localDate
        ? localParts(read.openedAt, window.timeZone).minuteOfDay
        : 0,
    signedMinute: localParts(read.signedAt, window.timeZone).minuteOfDay,
  }));
};

/**
 * Today's pace against the usual one: cumulative signed reads by clock time today over the 25th–75th
 * percentile band (and median) of the previous worked days, and the four headline figures "by this
 * time of day".
 *
 * @param database - Database.
 * @param userId - User.
 * @param now - Current time.
 * @returns The window (today), the clock frame, the curves and the figures.
 */
export const readPace = async (
  database: Database,
  userId: string,
  now: Date,
) => {
  const { paceStepMinutes, paceBaselineDays } = SERVER_CONFIG.stats;
  const window = await resolveWindow(database, userId, "today", now);
  const nowMinute = localParts(now, window.timeZone).minuteOfDay;
  const today = await loadReads(database, userId, window);
  const baseline = await loadReads(database, userId, {
    ...window,
    from: addDays(window.from, -paceBaselineDays),
    to: addDays(window.from, -1),
  });
  const all = [...today, ...baseline];
  const frame: [number, number] = [
    Math.floor(
      Math.min(nowMinute, ...all.map((entry) => entry.openedMinute)) / 60,
    ) * 60,
    Math.ceil(
      Math.max(nowMinute, ...all.map((entry) => entry.signedMinute)) / 60,
    ) * 60,
  ];
  const curves = paceCurves(today, baseline, paceStepMinutes, frame);
  const at = curves.at(nowMinute);
  const last = today[today.length - 1];
  const working =
    last &&
    now.getTime() - last.read.signedAt.getTime() <=
      SERVER_CONFIG.readingIntervals.breakMinutes * 60_000;
  const stretchStart = working
    ? Math.min(
        ...today
          .filter((entry) => entry.read.boutId === last.read.boutId)
          .map((entry) => entry.read.openedAt.getTime()),
      )
    : null;
  return {
    range: window,
    nowMinute,
    frame,
    baselineDays: curves.days,
    usual: curves.usual,
    today: curves.today,
    figures: {
      cases: at.today.cases,
      usualCases: at.usualCases,
      activeMs: at.today.activeMs,
      usualActiveMs: at.usualActiveMs,
      medianActiveMs: median(today.map((entry) => entry.read.activeMs)),
      usualMedianActiveMs: median(baseline.map((entry) => entry.read.activeMs)),
      stretchMs: stretchStart === null ? 0 : now.getTime() - stretchStart,
    },
  };
};

/**
 * Reads of a range and the reader's longer history the expected minutes are taken from.
 *
 * @param database - Database.
 * @param userId - User.
 * @param range - Range.
 * @param now - Current time.
 * @returns The window, the range's reads and the history's.
 */
const loadWithHistory = async (
  database: Database,
  userId: string,
  range: StatsRange,
  now: Date,
) => {
  const window = await resolveWindow(database, userId, range, now);
  const history = (
    await loadReads(database, userId, {
      ...window,
      from: addDays(
        window.to,
        -(
          Math.max(
            SERVER_CONFIG.stats.expectedHistoryDays,
            STATS_RANGES[range],
          ) - 1
        ),
      ),
    })
  ).map((entry) => entry.read);
  return {
    window,
    history,
    reads: history.filter((read) => read.localDate >= window.from),
  };
};

/**
 * Speed: actual against expected minutes per day or week, by local hour, by minutes of continuous
 * work and by region (to the 90th percentile), reads in one sitting against interrupted ones, cases
 * set aside and finished later, and cases per active hour against the reader's earlier history.
 *
 * @param database - Database.
 * @param userId - User.
 * @param range - Range.
 * @param now - Current time.
 * @returns The window, the step and each chart's data.
 */
export const readSpeed = async (
  database: Database,
  userId: string,
  range: StatsRange,
  now: Date,
) => {
  const { window, history, reads } = await loadWithHistory(
    database,
    userId,
    range,
    now,
  );
  const expected = expectedModel(history, SERVER_CONFIG.stats.expectedMinReads);
  const bucketMinutes = SERVER_CONFIG.stats.stretchBucketMinutes;
  return {
    range: window,
    step: stepOf(range),
    series: speedAgainstExpected(reads, expected, stepOf(range)),
    byHour: speedByHour(reads),
    bucketMinutes,
    byStretch: byStretchLength(reads, bucketMinutes),
    sittings: sittings(reads, stratumOf),
    byRegion: speedByRegion(reads),
    setAside: setAside(
      reads,
      SERVER_CONFIG.readingIntervals.breakMinutes * 60_000,
    ),
    perHour: casesPerActiveHour(
      reads,
      history.filter((read) => read.localDate < window.from),
      stepOf(range),
    ),
  };
};

/**
 * Second looks: reads that needed one, per step, per kind, and by minutes of continuous work.
 *
 * @param database - Database.
 * @param userId - User.
 * @param range - Range.
 * @param now - Current time.
 * @returns The window, the step, totals, steps, kinds and stretch buckets.
 */
export const readSecondLooks = async (
  database: Database,
  userId: string,
  range: StatsRange,
  now: Date,
) => {
  const window = await resolveWindow(database, userId, range, now);
  const reads = (await loadReads(database, userId, window)).map(
    (entry) => entry.read,
  );
  const bucketMinutes = SERVER_CONFIG.stats.stretchBucketMinutes;
  return {
    range: window,
    step: stepOf(range),
    ...secondLooks(reads, stepOf(range)),
    bucketMinutes,
    byStretch: byStretchLength(reads, bucketMinutes),
  };
};

/**
 * Reporting: the prefilled draft kept at Sign, what adds minutes, the slowest reads and priors opened.
 *
 * @param database - Database.
 * @param userId - User.
 * @param range - Range.
 * @param now - Current time.
 * @returns The window, the step and each block's data.
 */
export const readReporting = async (
  database: Database,
  userId: string,
  range: StatsRange,
  now: Date,
) => {
  const window = await resolveWindow(database, userId, range, now);
  const reads = (await loadReads(database, userId, window)).map(
    (entry) => entry.read,
  );
  return {
    range: window,
    step: stepOf(range),
    reads: reads.length,
    draft: draftKept(reads, stepOf(range)),
    factors: factorDeltas(reads),
    slowest: slowestReads(reads, SERVER_CONFIG.stats.slowestCount),
    priors: priorsOpened(reads, stepOf(range)),
  };
};

/**
 * Workload: each day's work stretches on the clock, the day roll-ups and weekly totals.
 *
 * @param database - Database.
 * @param userId - User.
 * @param range - Range.
 * @param now - Current time.
 * @returns The window, days with their stretches, roll-ups of worked days and weeks.
 */
export const readWorkload = async (
  database: Database,
  userId: string,
  range: StatsRange,
  now: Date,
) => {
  const window = await resolveWindow(database, userId, range, now);
  const reads = await loadReads(database, userId, window);
  const rollups = await database
    .select({
      date: userDailyStats.date,
      casesSigned: userDailyStats.casesSigned,
      activeMs: userDailyStats.activeMs,
    })
    .from(userDailyStats)
    .where(
      and(
        eq(userDailyStats.userId, userId),
        between(userDailyStats.date, window.from, window.to),
      ),
    )
    .orderBy(asc(userDailyStats.date));
  return {
    range: window,
    days: dayStretches(reads),
    rollups,
    weeks: weeklyTotals(reads.map((entry) => entry.read)),
    hours: hourCounts(reads.map((entry) => entry.read)),
  };
};

/**
 * Work stretches and breaks of one local day: from reading intervals when the day has them, else
 * from the read facts (generated history).
 *
 * @param database - Database.
 * @param userId - User.
 * @param date - Local `YYYY-MM-DD`.
 * @returns Bouts in time order (start, end, active time, reads signed) and the breaks between them.
 */
export const readBouts = async (
  database: Database,
  userId: string,
  date: string,
) => {
  const timeZone = await userTimezone(database, userId);
  const from = new Date(`${addDays(date, -1)}T00:00:00Z`);
  const to = new Date(`${addDays(date, 2)}T00:00:00Z`);
  const fromIntervals = await database
    .select({
      boutId: readingIntervals.boutId,
      startedAt: sql<string>`min(${readingIntervals.startedAt})`,
      endedAt: sql<string>`max(${readingIntervals.endedAt})`,
      activeMs: sql<number>`sum(${readingIntervals.activeMs})`.mapWith(Number),
    })
    .from(readingIntervals)
    .where(
      and(
        eq(readingIntervals.userId, userId),
        gte(readingIntervals.startedAt, from),
        lte(readingIntervals.startedAt, to),
        sql`(${readingIntervals.startedAt} AT TIME ZONE ${timeZone})::date = ${date}::date`,
      ),
    )
    .groupBy(readingIntervals.boutId);
  const reads = await database
    .select({
      boutId: caseReads.boutId,
      startedAt: sql<string>`min(${caseReads.openedAt})`,
      endedAt: sql<string>`max(${caseReads.signedAt})`,
      activeMs: sql<number>`sum(${caseReads.activeMs})`.mapWith(Number),
      reads: count(),
    })
    .from(caseReads)
    .where(readsIn(userId, { from: date, to: date }))
    .groupBy(caseReads.boutId);
  const readsByBout = new Map(reads.map((row) => [row.boutId, row.reads]));
  const source = fromIntervals.length ? fromIntervals : reads;
  const bouts = source
    .map((row) => ({
      boutId: row.boutId,
      startedAt: new Date(row.startedAt),
      endedAt: new Date(row.endedAt),
      activeMs: row.activeMs,
      reads: readsByBout.get(row.boutId) ?? 0,
    }))
    .sort(
      (first, second) => first.startedAt.getTime() - second.startedAt.getTime(),
    );
  const breaks = bouts.slice(1).map((bout, index) => ({
    startedAt: bouts[index].endedAt,
    endedAt: bout.startedAt,
    durationMs: Math.max(
      0,
      bout.startedAt.getTime() - bouts[index].endedAt.getTime(),
    ),
  }));
  return { date, timeZone, bouts, breaks };
};
