/**
 * Generated demo history: about six months of a radiologist's reading, so the statistics screen has
 * something to show on the first visit.
 *
 * Deterministic: the same seed (`stats.historySeed`) and the same anchor day give the same rows. The
 * history ends yesterday (local to the user) at the moment of the seed or the demo reset, so it is
 * always recent. It writes `case_reads` (with `case_id` null: historical reads have no case rows,
 * images or reports, and never reach the worklist) and one `user_daily_stats` row per working day.
 * Built-in patterns, each visible on its own chart:
 * - weekly rhythm: weekdays worked, Saturdays rarely, Sundays almost never, one week of leave;
 * - morning peak: the fastest reads fall between 9 and 11, the slowest after lunch and late;
 * - fatigue: a read gets slower and error signals more frequent with minutes into a work stretch;
 * - case factors: more priors, older patients, cervical studies and longer reports take longer.
 */
import { createHash } from "node:crypto";
import { eq } from "drizzle-orm";
import { SERVER_CONFIG } from "@/server/config";
import type { Database } from "@/server/db";
import { caseReads, userDailyStats } from "@/server/db/schema";
import {
  addDays,
  ageBandOf,
  localMoment,
  localParts,
} from "@/server/stats/local";

/** Rows inserted per statement. */
const INSERT_CHUNK = 500;

/** A seeded random source. */
interface Random {
  /** Uniform in [0, 1). */
  next: () => number;
  /** Uniform in [min, max). */
  between: (min: number, max: number) => number;
  /** Standard normal. */
  normal: () => number;
  /** A UUID-shaped id. */
  uuid: () => string;
}

/**
 * Seeded random source (mulberry32 on a SHA-256 of the seed).
 *
 * @param seed - Any text.
 * @returns The source.
 */
const createRandom = (seed: string): Random => {
  let state = createHash("sha256").update(seed).digest().readUInt32LE(0);
  const next = () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let value = state;
    value = Math.imul(value ^ (value >>> 15), value | 1);
    value ^= value + Math.imul(value ^ (value >>> 7), value | 61);
    return ((value ^ (value >>> 14)) >>> 0) / 4_294_967_296;
  };
  const hex = (digits: number) =>
    Array.from({ length: digits }, () =>
      Math.floor(next() * 16).toString(16),
    ).join("");
  return {
    next,
    between: (min, max) => min + next() * (max - min),
    normal: () =>
      Math.sqrt(-2 * Math.log(1 - next())) * Math.cos(2 * Math.PI * next()),
    uuid: () =>
      `${hex(8)}-${hex(4)}-4${hex(3)}-${"89ab"[Math.floor(next() * 4)]}${hex(3)}-${hex(12)}`,
  };
};

/** Speed factor of the local hour: the morning peak and the after-lunch and late slowdowns. */
const hourFactor = (hour: number): number =>
  hour < 9 ? 1.03 : hour < 11 ? 0.9 : hour < 13 ? 0.97 : hour < 15 ? 1.06 : 1.1;

/** Chance that a weekday (ISO, 1–7) is worked. */
const WORK_CHANCE = [0, 0.95, 0.96, 0.95, 0.94, 0.9, 0.14, 0.03];

/** Rows of the generated history. */
export interface GeneratedHistory {
  reads: (typeof caseReads.$inferInsert)[];
  days: (typeof userDailyStats.$inferInsert)[];
}

/**
 * Builds the history rows (no database access).
 *
 * @param userId - Whose history.
 * @param now - Moment of the seed or reset; the history ends the local day before it.
 * @param timeZone - The user's zone.
 * @returns Read facts and day roll-ups.
 */
export const buildDemoHistory = (
  userId: string,
  now: Date,
  timeZone: string,
): GeneratedHistory => {
  const { historyDays, historySeed } = SERVER_CONFIG.stats;
  const lastDay = addDays(localParts(now, timeZone).date, -1);
  const firstDay = addDays(lastDay, -(historyDays - 1));
  const random = createRandom(`${historySeed}:${lastDay}`);
  const leaveStart = Math.floor(random.between(0.3, 0.6) * historyDays);
  const reads: GeneratedHistory["reads"] = [];
  const days: GeneratedHistory["days"] = [];
  for (let offset = 0; offset < historyDays; offset += 1) {
    const date = addDays(firstDay, offset);
    const weekday = new Date(`${date}T12:00:00Z`).getUTCDay() || 7;
    const onLeave = offset >= leaveStart && offset < leaveStart + 7;
    if (onLeave || random.next() >= WORK_CHANCE[weekday]) continue;
    const light = weekday >= 6;
    const boutTotal = light ? 1 : 2 + Math.floor(random.next() * 3);
    let minute = Math.round(
      (light ? 9.5 * 60 : 8 * 60) +
        random.normal() * 25 +
        (weekday === 1 ? 15 : 0),
    );
    const day = {
      casesSigned: 0,
      activeMs: 0,
      firstActivityAt: null as Date | null,
      lastActivityAt: null as Date | null,
      boutCount: 0,
      longestBoutMs: 0,
      breakCount: 0,
      breakMs: 0,
    };
    for (let bout = 0; bout < boutTotal; bout += 1) {
      if (bout > 0) {
        const pause = Math.round(random.between(16, bout === 1 ? 55 : 35));
        minute += pause;
        day.breakCount += 1;
        day.breakMs += pause * 60_000;
      }
      const boutId = random.uuid();
      const boutStart = minute;
      const boutLength = light
        ? random.between(45, 90)
        : random.between(55, 150);
      let position = 0;
      while (minute - boutStart < boutLength && minute < 22 * 60) {
        position += 1;
        const minutesIntoBout = minute - boutStart;
        const roll = random.next();
        const priors =
          roll < 0.4
            ? 0
            : roll < 0.7
              ? 1
              : roll < 0.88
                ? 2
                : 3 + Math.floor(random.next() * 2);
        const ageYears = Math.round(random.between(24, 88));
        const region = random.next() < 0.7 ? "lumbar" : "cervical";
        const words = Math.round(random.between(110, 430));
        const keyImages = Math.floor(random.next() * 4.5);
        const hour = Math.floor(minute / 60);
        const activeMinutes =
          6.2 *
          (1 + 0.12 * Math.min(priors, 3)) *
          (ageYears >= 75 ? 1.15 : ageYears >= 60 ? 1.07 : 1) *
          (region === "cervical" ? 1.08 : 1) *
          Math.sqrt(words / 250) *
          (1 + 0.06 * keyImages) *
          hourFactor(hour) *
          (1 + 0.0035 * minutesIntoBout) *
          (weekday === 1 ? 1.04 : weekday === 5 ? 1.03 : 1) *
          Math.exp(random.normal() * 0.22);
        const activeMs = Math.round(activeMinutes * 60_000);
        const wallMs = Math.round(activeMs * random.between(1.08, 1.5));
        const openedAt = localMoment(date, minute, timeZone);
        const signedAt = new Date(openedAt.getTime() + wallMs);
        const risk = 0.03 + 0.0012 * minutesIntoBout + (hour >= 16 ? 0.03 : 0);
        const local = localParts(signedAt, timeZone);
        reads.push({
          id: random.uuid(),
          userId,
          caseId: null,
          openedAt,
          signedAt,
          activeMs,
          wallMs,
          intervalCount: 1 + Math.floor(random.next() * 3),
          boutId,
          positionInBout: position,
          minutesIntoBout: Math.round(minutesIntoBout),
          localHour: local.hour,
          localWeekday: local.weekday,
          localDate: local.date,
          priorsCount: priors,
          ageBand: ageBandOf(ageYears),
          sex: random.next() < 0.52 ? "F" : "M",
          region,
          wordCount: words,
          keyImageCount: keyImages,
          lateralityFlags: random.next() < risk ? 1 : 0,
          aiSuggestionsAccepted:
            random.next() < risk * 2 ? 1 + Math.floor(random.next() * 2) : 0,
          validationFailures: random.next() < risk * 0.6 ? 1 : 0,
          reopenedDuringHold: random.next() < risk * 0.5,
          conflicts: random.next() < risk * 0.2 ? 1 : 0,
        });
        day.casesSigned += 1;
        day.activeMs += activeMs;
        day.firstActivityAt ??= openedAt;
        day.lastActivityAt = signedAt;
        minute += wallMs / 60_000 + random.between(0.5, 2);
      }
      day.boutCount += 1;
      day.longestBoutMs = Math.max(
        day.longestBoutMs,
        Math.round((minute - boutStart) * 60_000),
      );
    }
    days.push({ userId, date, ...day });
  }
  return { reads, days };
};

/**
 * Replaces a user's statistics with a freshly generated history.
 *
 * @param database - Database or transaction (the demo reset runs it inside its own).
 * @param userId - Whose statistics.
 * @param now - Moment of the seed or reset.
 * @param timeZone - The user's zone.
 * @returns Numbers of read facts and days written.
 */
export const writeDemoHistory = async (
  database: Database,
  userId: string,
  now: Date,
  timeZone: string,
): Promise<{ reads: number; days: number }> => {
  const { reads, days } = buildDemoHistory(userId, now, timeZone);
  await database.delete(caseReads).where(eq(caseReads.userId, userId));
  await database
    .delete(userDailyStats)
    .where(eq(userDailyStats.userId, userId));
  for (let index = 0; index < reads.length; index += INSERT_CHUNK)
    await database
      .insert(caseReads)
      .values(reads.slice(index, index + INSERT_CHUNK));
  for (let index = 0; index < days.length; index += INSERT_CHUNK)
    await database
      .insert(userDailyStats)
      .values(days.slice(index, index + INSERT_CHUNK));
  return { reads: reads.length, days: days.length };
};
