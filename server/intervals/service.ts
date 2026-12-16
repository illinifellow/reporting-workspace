/**
 * Reading intervals: stretches of active reading sent in batches by the client's activity tracker.
 *
 * Each interval gets its bout (continuous work stretch) at insert: it joins the bout of the user's
 * latest earlier interval when the gap is shorter than `readingIntervals.breakMinutes`, else opens a
 * new one. Interval ids come from the client, so a replayed batch inserts nothing twice. The day
 * roll-up of every touched local date is recomputed in the same transaction.
 */
import { randomUUID } from "node:crypto";
import { and, desc, eq, inArray, lte } from "drizzle-orm";
import { ERROR_CODES } from "@/modules/error/codes";
import { SERVER_CONFIG } from "@/server/config";
import type { Database } from "@/server/db";
import { cases, readingIntervals } from "@/server/db/schema";
import { ApiError } from "@/server/http/errors";
import { refreshDailyStats, userTimezone } from "@/server/stats/facts";
import { localParts } from "@/server/stats/local";

/** One interval as sent by the client. */
export interface IntervalInput {
  id: string;
  caseId: string;
  startedAt: Date;
  endedAt: Date;
  activeMs: number;
}

/**
 * Stores a batch of intervals.
 *
 * @param database - Database.
 * @param userId - Session user.
 * @param intervals - The batch (any order).
 * @returns Ids inserted now and ids already stored (replays).
 * @throws ApiError 422 VALIDATION_FAILED for an interval that ends before it starts, lasts longer
 *   than `readingIntervals.maxIntervalMinutes` or holds more active time than its span; 404/403 for
 *   a case that is unknown, historical or another user's.
 */
export const storeIntervals = async (
  database: Database,
  userId: string,
  intervals: IntervalInput[],
): Promise<{ inserted: string[]; duplicates: string[] }> => {
  const maxSpan = SERVER_CONFIG.readingIntervals.maxIntervalMinutes * 60_000;
  intervals.forEach((interval, index) => {
    const span = interval.endedAt.getTime() - interval.startedAt.getTime();
    if (span <= 0 || span > maxSpan || interval.activeMs > span)
      throw new ApiError(
        422,
        ERROR_CODES.VALIDATION_FAILED,
        "Interval span or active time out of range",
        { issues: [{ path: `body.intervals.${index}`, code: "out_of_range" }] },
      );
  });
  const breakMs = SERVER_CONFIG.readingIntervals.breakMinutes * 60_000;
  return database.transaction(async (transaction) => {
    const caseIds = [...new Set(intervals.map((interval) => interval.caseId))];
    const owned = await transaction
      .select({
        id: cases.id,
        assigneeId: cases.assigneeId,
        isHistorical: cases.isHistorical,
      })
      .from(cases)
      .where(inArray(cases.id, caseIds));
    for (const caseId of caseIds) {
      const row = owned.find((candidate) => candidate.id === caseId);
      if (!row || row.isHistorical)
        throw new ApiError(404, ERROR_CODES.NOT_FOUND, "Unknown case");
      if (row.assigneeId !== userId)
        throw new ApiError(
          403,
          ERROR_CODES.CASE_FORBIDDEN,
          "Case assigned to another user",
        );
    }
    const stored = await transaction
      .select({ id: readingIntervals.id })
      .from(readingIntervals)
      .where(
        inArray(
          readingIntervals.id,
          intervals.map((interval) => interval.id),
        ),
      );
    const storedIds = new Set(stored.map((row) => row.id));
    const fresh = intervals
      .filter((interval) => !storedIds.has(interval.id))
      .sort(
        (first, second) =>
          first.startedAt.getTime() - second.startedAt.getTime(),
      );
    const timeZone = await userTimezone(transaction, userId);
    const dates = new Set<string>();
    for (const interval of fresh) {
      const [previous] = await transaction
        .select({
          endedAt: readingIntervals.endedAt,
          boutId: readingIntervals.boutId,
        })
        .from(readingIntervals)
        .where(
          and(
            eq(readingIntervals.userId, userId),
            lte(readingIntervals.startedAt, interval.startedAt),
          ),
        )
        .orderBy(desc(readingIntervals.startedAt))
        .limit(1);
      const boutId =
        previous &&
        interval.startedAt.getTime() - previous.endedAt.getTime() < breakMs
          ? previous.boutId
          : randomUUID();
      await transaction
        .insert(readingIntervals)
        .values({ ...interval, userId, boutId })
        .onConflictDoNothing();
      dates.add(localParts(interval.startedAt, timeZone).date);
    }
    for (const date of dates)
      await refreshDailyStats(transaction, userId, date, timeZone);
    return {
      inserted: fresh.map((interval) => interval.id),
      duplicates: [...storedIds],
    };
  });
};
