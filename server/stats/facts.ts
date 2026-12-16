/**
 * Statistics facts written inside other transactions: the daily roll-up and the read fact of a sign.
 *
 * `user_daily_stats` is recomputed for one local date from that date's reading intervals and read
 * facts whenever an interval batch or a signature touches it, so the row never drifts from its
 * sources. `case_reads` gets one row per signature, carrying everything the statistics screen groups
 * by (local time, work stretch position, patient and study attributes, error signals, the words of
 * the prefilled draft kept at Sign, the levels with a finding and the priors the viewers showed).
 */
import { and, asc, count, eq, gte, lt, sql } from "drizzle-orm";
import type { Database } from "@/server/db";
import {
  caseReads,
  casePriors,
  cases,
  patients,
  rateLimits,
  readingIntervals,
  reportVersions,
  studies,
  userDailyStats,
  users,
} from "@/server/db/schema";
import { SERVER_CONFIG } from "@/server/config";
import { collectKeyImageIds } from "@/server/report/document";
import {
  documentWords,
  findingLevelCount,
  keptWordCount,
} from "@/server/stats/document";
import {
  addDays,
  ageBandOf,
  localParts,
  resolveTimezone,
} from "@/server/stats/local";

/** Counter class of refused signs (a sign check failed), keyed `userId:caseId`. */
export const SIGN_REFUSED_CLASS = "signRefused";

/** Signals of a read the client knows best (its own deterministic checks and applied suggestions). */
export interface ReadSignals {
  /** Laterality remarks still open when Sign was pressed. */
  lateralityFlags: number;
  /** AI review suggestions applied while reading. */
  aiSuggestionsAccepted: number;
  /** Prior studies whose series a viewer showed during the read. */
  priorsViewed: number;
}

/**
 * Time zone of a user.
 *
 * @param database - Database or transaction.
 * @param userId - User.
 * @returns The usable zone.
 */
export const userTimezone = async (
  database: Database,
  userId: string,
): Promise<string> => {
  const [row] = await database
    .select({ timezone: users.timezone })
    .from(users)
    .where(eq(users.id, userId));
  return resolveTimezone(row?.timezone);
};

/**
 * Recomputes one day's roll-up from that day's intervals and read facts.
 *
 * Bouts are the distinct `bout_id`s of the day's intervals; a bout's length is its wall span; breaks
 * are the gaps between consecutive bouts. Days without intervals (generated history) keep their
 * bout figures and only get `cases_signed` refreshed.
 *
 * @param database - Transaction.
 * @param userId - User.
 * @param date - Local `YYYY-MM-DD`.
 * @param timeZone - The user's zone.
 */
export const refreshDailyStats = async (
  database: Database,
  userId: string,
  date: string,
  timeZone: string,
): Promise<void> => {
  const from = new Date(`${addDays(date, -1)}T00:00:00Z`);
  const to = new Date(`${addDays(date, 2)}T00:00:00Z`);
  const intervals = await database
    .select({
      startedAt: readingIntervals.startedAt,
      endedAt: readingIntervals.endedAt,
      activeMs: readingIntervals.activeMs,
      boutId: readingIntervals.boutId,
    })
    .from(readingIntervals)
    .where(
      and(
        eq(readingIntervals.userId, userId),
        gte(readingIntervals.startedAt, from),
        lt(readingIntervals.startedAt, to),
        sql`(${readingIntervals.startedAt} AT TIME ZONE ${timeZone})::date = ${date}::date`,
      ),
    )
    .orderBy(asc(readingIntervals.startedAt));
  const [{ signed }] = await database
    .select({ signed: count() })
    .from(caseReads)
    .where(and(eq(caseReads.userId, userId), eq(caseReads.localDate, date)));
  const [existing] = await database
    .select()
    .from(userDailyStats)
    .where(
      and(eq(userDailyStats.userId, userId), eq(userDailyStats.date, date)),
    );
  if (!intervals.length) {
    if (existing)
      await database
        .update(userDailyStats)
        .set({ casesSigned: signed })
        .where(
          and(eq(userDailyStats.userId, userId), eq(userDailyStats.date, date)),
        );
    else if (signed)
      await database
        .insert(userDailyStats)
        .values({ userId, date, casesSigned: signed });
    return;
  }
  const bouts = new Map<string, { start: number; end: number }>();
  for (const interval of intervals) {
    const bout = bouts.get(interval.boutId);
    const start = interval.startedAt.getTime();
    const end = interval.endedAt.getTime();
    if (!bout) bouts.set(interval.boutId, { start, end });
    else {
      bout.start = Math.min(bout.start, start);
      bout.end = Math.max(bout.end, end);
    }
  }
  const ordered = [...bouts.values()].sort(
    (first, second) => first.start - second.start,
  );
  let breakMs = 0;
  for (let index = 1; index < ordered.length; index += 1)
    breakMs += Math.max(0, ordered[index].start - ordered[index - 1].end);
  const values = {
    casesSigned: signed,
    activeMs: intervals.reduce(
      (total, interval) => total + interval.activeMs,
      0,
    ),
    firstActivityAt: intervals[0].startedAt,
    lastActivityAt: new Date(
      Math.max(...intervals.map((interval) => interval.endedAt.getTime())),
    ),
    boutCount: ordered.length,
    longestBoutMs: Math.max(...ordered.map((bout) => bout.end - bout.start)),
    breakCount: Math.max(0, ordered.length - 1),
    breakMs,
  };
  await database
    .insert(userDailyStats)
    .values({ userId, date, ...values })
    .onConflictDoUpdate({
      target: [userDailyStats.userId, userDailyStats.date],
      set: values,
    });
};

/**
 * Writes the read fact of a signature and refreshes that day's roll-up.
 *
 * @param database - The sign transaction.
 * @param input - Case, user, signed version document and stats, sign time, client signals.
 * @returns The local date the read counts for.
 */
export const recordCaseRead = async (
  database: Database,
  input: {
    caseId: string;
    userId: string;
    signedAt: Date;
    words: number;
    document: unknown;
    signals: ReadSignals;
  },
): Promise<string> => {
  const timeZone = await userTimezone(database, input.userId);
  const intervals = await database
    .select({
      startedAt: readingIntervals.startedAt,
      endedAt: readingIntervals.endedAt,
      activeMs: readingIntervals.activeMs,
      boutId: readingIntervals.boutId,
    })
    .from(readingIntervals)
    .where(
      and(
        eq(readingIntervals.caseId, input.caseId),
        eq(readingIntervals.userId, input.userId),
      ),
    )
    .orderBy(asc(readingIntervals.startedAt));
  const openedAt = intervals[0]?.startedAt ?? input.signedAt;
  const boutId = intervals[intervals.length - 1]?.boutId ?? null;
  let positionInBout = 1;
  let minutesIntoBout = 0;
  if (boutId) {
    const [bout] = await database
      .select({ start: sql<string>`min(${readingIntervals.startedAt})` })
      .from(readingIntervals)
      .where(eq(readingIntervals.boutId, boutId));
    const [{ before }] = await database
      .select({ before: count() })
      .from(caseReads)
      .where(
        and(eq(caseReads.userId, input.userId), eq(caseReads.boutId, boutId)),
      );
    positionInBout = before + 1;
    minutesIntoBout = Math.max(
      0,
      Math.round(
        (input.signedAt.getTime() - new Date(bout.start).getTime()) / 60_000,
      ),
    );
  }
  const [subject] = await database
    .select({
      ageYears: patients.ageYears,
      sex: patients.sex,
      region: studies.region,
    })
    .from(cases)
    .innerJoin(studies, eq(studies.id, cases.targetStudyId))
    .innerJoin(patients, eq(patients.id, studies.patientId))
    .where(eq(cases.id, input.caseId));
  const [{ priors }] = await database
    .select({ priors: count() })
    .from(casePriors)
    .where(eq(casePriors.caseId, input.caseId));
  const kinds = await database
    .select({ kind: reportVersions.kind, total: count() })
    .from(reportVersions)
    .where(eq(reportVersions.caseId, input.caseId))
    .groupBy(reportVersions.kind);
  const kindCount = (kind: string) =>
    kinds.find((row) => row.kind === kind)?.total ?? 0;
  const [prefill] = await database
    .select({ document: reportVersions.document })
    .from(reportVersions)
    .where(
      and(
        eq(reportVersions.caseId, input.caseId),
        eq(reportVersions.kind, "prefill"),
      ),
    )
    .orderBy(asc(reportVersions.seq))
    .limit(1);
  const draftWords = prefill ? documentWords(prefill.document) : [];
  const [refused] = await database
    .select({ count: rateLimits.count })
    .from(rateLimits)
    .where(
      and(
        eq(rateLimits.routeClass, SIGN_REFUSED_CLASS),
        eq(rateLimits.key, `${input.userId}:${input.caseId}`),
      ),
    );
  const local = localParts(input.signedAt, timeZone);
  await database.insert(caseReads).values({
    userId: input.userId,
    caseId: input.caseId,
    openedAt,
    signedAt: input.signedAt,
    activeMs: intervals.reduce(
      (total, interval) => total + interval.activeMs,
      0,
    ),
    wallMs: Math.max(0, input.signedAt.getTime() - openedAt.getTime()),
    intervalCount: intervals.length,
    boutId,
    positionInBout,
    minutesIntoBout,
    localHour: local.hour,
    localWeekday: local.weekday,
    localDate: local.date,
    priorsCount: Math.min(priors, 32_767),
    ageBand: ageBandOf(subject.ageYears),
    sex: subject.sex,
    region: subject.region,
    wordCount: input.words,
    keyImageCount: collectKeyImageIds(input.document).length,
    lateralityFlags: input.signals.lateralityFlags,
    aiSuggestionsAccepted: input.signals.aiSuggestionsAccepted,
    validationFailures: refused?.count ?? 0,
    // The version being signed is not inserted yet: any earlier `signed` version means a reopen.
    reopenedDuringHold: kindCount("signed") > 0,
    conflicts: kindCount("conflict"),
    prefillWordCount: draftWords.length,
    prefillKeptWords: keptWordCount(draftWords, documentWords(input.document)),
    findingLevels: Math.min(
      findingLevelCount(input.document, SERVER_CONFIG.stats.findings),
      32_767,
    ),
    priorsViewed: Math.min(input.signals.priorsViewed, priors, 32_767),
  });
  await refreshDailyStats(database, input.userId, local.date, timeZone);
  return local.date;
};

/**
 * Counts a sign refused by a sign check, for the read fact's `validation_failures`.
 *
 * @param database - Database.
 * @param userId - User.
 * @param caseId - Case.
 * @param now - Current time.
 */
export const countRefusedSign = async (
  database: Database,
  userId: string,
  caseId: string,
  now: Date,
): Promise<void> => {
  await database
    .insert(rateLimits)
    .values({
      routeClass: SIGN_REFUSED_CLASS,
      key: `${userId}:${caseId}`,
      windowStart: now,
      count: 1,
    })
    .onConflictDoUpdate({
      target: [rateLimits.routeClass, rateLimits.key],
      set: { count: sql`${rateLimits.count} + 1` },
    });
};

/**
 * Removes the read fact of a reopened sign and refreshes that day's roll-up.
 *
 * @param database - The reopen transaction.
 * @param caseId - Case.
 * @param userId - User.
 * @param signedAt - Time of the reopened sign.
 */
export const forgetCaseRead = async (
  database: Database,
  caseId: string,
  userId: string,
  signedAt: Date,
): Promise<void> => {
  const removed = await database
    .delete(caseReads)
    .where(
      and(
        eq(caseReads.caseId, caseId),
        eq(caseReads.userId, userId),
        eq(caseReads.signedAt, signedAt),
      ),
    )
    .returning({ localDate: caseReads.localDate });
  if (!removed.length) return;
  const timeZone = await userTimezone(database, userId);
  for (const date of new Set(removed.map((row) => row.localDate)))
    await refreshDailyStats(database, userId, date, timeZone);
};
