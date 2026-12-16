/**
 * Statistics reads: every answer comes from the read facts (`case_reads`, ranged by the
 * `(user_id, signed_at)` index) and the day roll-ups (`user_daily_stats`, primary key
 * `(user_id, date)`), never from raw reports. Six months are a few thousand rows.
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

/** Ranges of the statistics screen and their length in days. */
export const STATS_RANGES = {
  today: 1,
  week: 7,
  month: 30,
  "6months": 183,
} as const;

/** One range. */
export type StatsRange = keyof typeof STATS_RANGES;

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

/** Median of active time per read, in ms. */
const MEDIAN_ACTIVE =
  sql<number>`coalesce(percentile_cont(0.5) within group (order by ${caseReads.activeMs}), 0)`.mapWith(
    Number,
  );

/** 90th percentile of active time per read, in ms. */
const P90_ACTIVE =
  sql<number>`coalesce(percentile_cont(0.9) within group (order by ${caseReads.activeMs}), 0)`.mapWith(
    Number,
  );

/** Reads carrying any error signal. */
const FLAGGED =
  sql<number>`count(*) filter (where ${caseReads.reopenedDuringHold} or ${caseReads.lateralityFlags} > 0 or ${caseReads.validationFailures} > 0 or ${caseReads.aiSuggestionsAccepted} > 0 or ${caseReads.conflicts} > 0)`.mapWith(
    Number,
  );

/**
 * Median of a numeric column over day roll-ups with activity.
 *
 * @param column - Roll-up column.
 * @returns The SQL expression.
 */
const dailyMedian = (column: SQL | typeof userDailyStats.casesSigned) =>
  sql<number>`coalesce(percentile_cont(0.5) within group (order by ${column}), 0)`.mapWith(
    Number,
  );

/**
 * Today against the median of the previous 30 days, plus totals of the range.
 *
 * @param database - Database.
 * @param userId - User.
 * @param range - Range of the totals.
 * @param now - Current time.
 * @returns `today`, `baseline` (30-day medians of days worked) and `range` totals.
 */
export const readSummary = async (
  database: Database,
  userId: string,
  range: StatsRange,
  now: Date,
) => {
  const window = await resolveWindow(database, userId, range, now);
  const today = window.to;
  const [day] = await database
    .select()
    .from(userDailyStats)
    .where(
      and(eq(userDailyStats.userId, userId), eq(userDailyStats.date, today)),
    );
  const [todayReads] = await database
    .select({ medianActiveMs: MEDIAN_ACTIVE })
    .from(caseReads)
    .where(readsIn(userId, { from: today, to: today }));
  const baselineWindow = { from: addDays(today, -30), to: addDays(today, -1) };
  const [baselineDays] = await database
    .select({
      casesSigned: dailyMedian(userDailyStats.casesSigned),
      activeMs: dailyMedian(sql`${userDailyStats.activeMs}`),
      longestBoutMs: dailyMedian(sql`${userDailyStats.longestBoutMs}`),
    })
    .from(userDailyStats)
    .where(
      and(
        eq(userDailyStats.userId, userId),
        between(userDailyStats.date, baselineWindow.from, baselineWindow.to),
        sql`${userDailyStats.casesSigned} > 0`,
      ),
    );
  const [baselineReads] = await database
    .select({ medianActiveMs: MEDIAN_ACTIVE })
    .from(caseReads)
    .where(readsIn(userId, baselineWindow));
  const [totals] = await database
    .select({
      reads: count(),
      activeMs: sql<number>`coalesce(sum(${caseReads.activeMs}), 0)`.mapWith(
        Number,
      ),
      medianActiveMs: MEDIAN_ACTIVE,
      p90ActiveMs: P90_ACTIVE,
      medianWallMs:
        sql<number>`coalesce(percentile_cont(0.5) within group (order by ${caseReads.wallMs}), 0)`.mapWith(
          Number,
        ),
      daysWorked: sql<number>`count(distinct ${caseReads.localDate})`.mapWith(
        Number,
      ),
    })
    .from(caseReads)
    .where(readsIn(userId, window));
  return {
    range: { from: window.from, to: window.to, timeZone: window.timeZone },
    today: {
      date: today,
      casesSigned: day?.casesSigned ?? 0,
      activeMs: day?.activeMs ?? 0,
      longestBoutMs: day?.longestBoutMs ?? 0,
      medianActiveMs: todayReads.medianActiveMs,
    },
    baseline: {
      days: 30,
      casesSigned: baselineDays.casesSigned,
      activeMs: baselineDays.activeMs,
      longestBoutMs: baselineDays.longestBoutMs,
      medianActiveMs: baselineReads.medianActiveMs,
    },
    totals,
  };
};

/**
 * Day roll-ups of the range and the weekly trend.
 *
 * @param database - Database.
 * @param userId - User.
 * @param range - Range.
 * @param now - Current time.
 * @returns `days` (only days with a roll-up) and `weeks` (ISO weeks, Monday dates).
 */
export const readDaily = async (
  database: Database,
  userId: string,
  range: StatsRange,
  now: Date,
) => {
  const window = await resolveWindow(database, userId, range, now);
  const days = await database
    .select({
      date: userDailyStats.date,
      casesSigned: userDailyStats.casesSigned,
      activeMs: userDailyStats.activeMs,
      boutCount: userDailyStats.boutCount,
      longestBoutMs: userDailyStats.longestBoutMs,
      breakCount: userDailyStats.breakCount,
      breakMs: userDailyStats.breakMs,
    })
    .from(userDailyStats)
    .where(
      and(
        eq(userDailyStats.userId, userId),
        between(userDailyStats.date, window.from, window.to),
      ),
    )
    .orderBy(asc(userDailyStats.date));
  const week = sql<string>`to_char(date_trunc('week', ${caseReads.localDate}::timestamp), 'YYYY-MM-DD')`;
  const weeks = await database
    .select({
      weekStart: week,
      reads: count(),
      activeMs: sql<number>`sum(${caseReads.activeMs})`.mapWith(Number),
      medianActiveMs: MEDIAN_ACTIVE,
      flagged: FLAGGED,
    })
    .from(caseReads)
    .where(readsIn(userId, window))
    .groupBy(week)
    .orderBy(week);
  return { range: window, days, weeks };
};

/**
 * Reads by local weekday and hour.
 *
 * @param database - Database.
 * @param userId - User.
 * @param range - Range.
 * @param now - Current time.
 * @returns Cells with reads and median active time (ISO weekday 1–7, hour 0–23).
 */
export const readHeatmap = async (
  database: Database,
  userId: string,
  range: StatsRange,
  now: Date,
) => {
  const window = await resolveWindow(database, userId, range, now);
  const cells = await database
    .select({
      weekday: caseReads.localWeekday,
      hour: caseReads.localHour,
      reads: count(),
      medianActiveMs: MEDIAN_ACTIVE,
    })
    .from(caseReads)
    .where(readsIn(userId, window))
    .groupBy(caseReads.localWeekday, caseReads.localHour)
    .orderBy(caseReads.localWeekday, caseReads.localHour);
  return { range: window, cells };
};

/**
 * Speed through the day and along a work stretch.
 *
 * @param database - Database.
 * @param userId - User.
 * @param range - Range.
 * @param now - Current time.
 * @returns `byHour` and `byPosition` (case number within its stretch, the last bucket `15` = 15+).
 */
export const readSpeed = async (
  database: Database,
  userId: string,
  range: StatsRange,
  now: Date,
) => {
  const window = await resolveWindow(database, userId, range, now);
  const byHour = await database
    .select({
      hour: caseReads.localHour,
      reads: count(),
      medianActiveMs: MEDIAN_ACTIVE,
      p90ActiveMs: P90_ACTIVE,
    })
    .from(caseReads)
    .where(readsIn(userId, window))
    .groupBy(caseReads.localHour)
    .orderBy(caseReads.localHour);
  const position = sql<number>`least(${caseReads.positionInBout}, 15)`.mapWith(
    Number,
  );
  const byPosition = await database
    .select({ position, reads: count(), medianActiveMs: MEDIAN_ACTIVE })
    .from(caseReads)
    .where(readsIn(userId, window))
    .groupBy(position)
    .orderBy(position);
  return { range: window, byHour, byPosition };
};

/**
 * Time per read and error signals by minutes of continuous work.
 *
 * @param database - Database.
 * @param userId - User.
 * @param range - Range.
 * @param now - Current time.
 * @returns Buckets of `stats.fatigueBucketMinutes` with reads, median active time and the counts of
 *   each error signal (reopened during hold, laterality remarks, refused signs, applied AI
 *   suggestions, version conflicts) and of reads carrying any of them.
 */
export const readFatigue = async (
  database: Database,
  userId: string,
  range: StatsRange,
  now: Date,
) => {
  const window = await resolveWindow(database, userId, range, now);
  const size = SERVER_CONFIG.stats.fatigueBucketMinutes;
  // A config integer, inlined: a bound parameter would differ between SELECT and GROUP BY.
  const width = sql.raw(String(Math.trunc(size)));
  const bucket =
    sql<number>`(${caseReads.minutesIntoBout} / ${width}) * ${width}`.mapWith(
      Number,
    );
  const buckets = await database
    .select({
      fromMinute: bucket,
      reads: count(),
      medianActiveMs: MEDIAN_ACTIVE,
      flagged: FLAGGED,
      reopened:
        sql<number>`count(*) filter (where ${caseReads.reopenedDuringHold})`.mapWith(
          Number,
        ),
      lateralityFlags:
        sql<number>`coalesce(sum(${caseReads.lateralityFlags}), 0)`.mapWith(
          Number,
        ),
      validationFailures:
        sql<number>`coalesce(sum(${caseReads.validationFailures}), 0)`.mapWith(
          Number,
        ),
      aiSuggestionsAccepted:
        sql<number>`coalesce(sum(${caseReads.aiSuggestionsAccepted}), 0)`.mapWith(
          Number,
        ),
      conflicts: sql<number>`coalesce(sum(${caseReads.conflicts}), 0)`.mapWith(
        Number,
      ),
    })
    .from(caseReads)
    .where(readsIn(userId, window))
    .groupBy(bucket)
    .orderBy(bucket);
  return { range: window, bucketMinutes: size, buckets };
};

/**
 * Time per read by case factor.
 *
 * @param database - Database.
 * @param userId - User.
 * @param range - Range.
 * @param now - Current time.
 * @returns Groups per factor: priors (`0`, `1`, `2`, `3+`), age band, region, report length
 *   (`<200`, `200-299`, `300+` words) and key images (`0`, `1-2`, `3+`).
 */
export const readFactors = async (
  database: Database,
  userId: string,
  range: StatsRange,
  now: Date,
) => {
  const window = await resolveWindow(database, userId, range, now);
  const groupBy = async (key: SQL<string>) =>
    database
      .select({
        group: key,
        reads: count(),
        medianActiveMs: MEDIAN_ACTIVE,
        p90ActiveMs: P90_ACTIVE,
      })
      .from(caseReads)
      .where(readsIn(userId, window))
      .groupBy(key)
      .orderBy(key);
  return {
    range: window,
    priors: await groupBy(
      sql<string>`case when ${caseReads.priorsCount} >= 3 then '3+' else ${caseReads.priorsCount}::text end`,
    ),
    age: await groupBy(sql<string>`${caseReads.ageBand}`),
    region: await groupBy(sql<string>`${caseReads.region}::text`),
    words: await groupBy(
      sql<string>`case when ${caseReads.wordCount} < 200 then '<200' when ${caseReads.wordCount} < 300 then '200-299' else '300+' end`,
    ),
    keyImages: await groupBy(
      sql<string>`case when ${caseReads.keyImageCount} = 0 then '0' when ${caseReads.keyImageCount} <= 2 then '1-2' else '3+' end`,
    ),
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
