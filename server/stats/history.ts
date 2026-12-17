/**
 * Generated demo history: about six months of a radiologist's reading plus today up to the moment of
 * the seed, so the statistics screen has something to show on the first visit.
 *
 * Deterministic: the same seed (`stats.historySeed`) and the same anchor day give the same rows. The
 * history ends at the moment of the seed or the demo reset, so it is always recent. It writes
 * `case_reads` (with `case_id` null: historical reads have no case rows, images or reports, and never
 * reach the worklist) and one `user_daily_stats` row per working day. Built-in patterns, each visible
 * on its own chart:
 * - complexity drives the rest: levels with a finding (more with age) set report length, key images,
 *   minutes per case and how much of the prefilled draft survives;
 * - case mix moves: the cervical share changes by month and one three-week block carries more
 *   priors, so actual and expected minutes move together there; the two weeks after a week of leave
 *   are slower and cervical reads get faster over the months, where actual and expected part;
 * - interruptions: a second sitting is more likely mid-morning and mid-afternoon and adds wall and
 *   active time; some interrupted cases are set aside (opened before one or two other cases, signed
 *   after them), more often at the midday peaks and in the overloaded week; a few heavy reads, mostly
 *   interrupted ones;
 * - second looks rise with minutes into a stretch and in the last 45 minutes of a day, when the
 *   reader also speeds up; laterality remarks become rarer over the months;
 * - priors are opened less often late in a stretch;
 * - day shapes: two long days a week, a short Friday, a lunch break on full days, later starts in
 *   winter; today starts late and catches up from late morning;
 * - contrast: every week and every day carry their own load and speed, weekends are mostly off, and
 *   the half-year holds dated episodes (`planEpisodes`): a slump, an overloaded week with evening
 *   work, a streak of long stretches with few breaks where pace decays, a month of steady speed-up
 *   and a few late nights.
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

/** Rows inserted per statement (`stats.insertChunk`). */
const INSERT_CHUNK = SERVER_CONFIG.stats.insertChunk;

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
  hour < 9
    ? 1.03
    : hour < 11
      ? 0.92
      : hour < 13
        ? 0.97
        : hour < 15
          ? 1.05
          : 1.08;

/** Chance that a weekday (ISO, 1–7) is worked. */
const WORK_CHANCE = [0, 0.95, 0.96, 0.95, 0.94, 0.9, 0.07, 0.02];

/** Latest minute of the day a read may open (local). */
const LAST_MINUTE = 23.75 * 60;

/** Dated stretches of the half-year that differ from the usual, as day offsets from its start. */
interface Episodes {
  /** Slower, shorter days. */
  slump: [number, number];
  /** Longer days, more stretches, shorter breaks, a worked weekend, evenings. */
  overload: [number, number];
  /** One or two very long stretches a day with short breaks; pace decays inside them. */
  fatigue: [number, number];
  /** Speed improves steadily from the start to the end of it. */
  improving: [number, number];
  /** Days with an evening stretch late into the night. */
  lateNights: Set<number>;
}

/**
 * Places the episodes away from the leave week and the priors block.
 *
 * @param days - Length of the history in days.
 * @param random - Seeded source.
 * @returns Episode ranges (start inclusive, end exclusive).
 */
const planEpisodes = (days: number, random: Random): Episodes => {
  const at = (from: number, to: number) =>
    Math.floor(random.between(from, to) * days);
  const span = (start: number, length: number): [number, number] => [
    start,
    start + length,
  ];
  const lateNights = new Set<number>();
  while (lateNights.size < 4) lateNights.add(at(0.05, 0.97));
  return {
    slump: span(at(0.12, 0.2), 12),
    overload: span(at(0.55, 0.6), 7),
    fatigue: span(at(0.83, 0.86), 8),
    improving: span(days - 40, 34),
    lateNights,
  };
};

/** Whether an offset falls inside a range. */
const within = (offset: number, [start, end]: [number, number]) =>
  offset >= start && offset < end;

/** Kinds of second look a flagged read carries, with their base shares (laterality drifts down). */
const SECOND_LOOK_SHARES = { reopen: 0.45, refused: 0.3, laterality: 0.2 };

/** Rows of the generated history. */
export interface GeneratedHistory {
  reads: (typeof caseReads.$inferInsert)[];
  days: (typeof userDailyStats.$inferInsert)[];
}

/**
 * Work stretches of a day, in minutes: lengths and the breaks before each one (the first has none).
 *
 * @param weekday - ISO weekday.
 * @param random - Seeded source.
 * @returns Stretch lengths and break lengths.
 */
const planDay = (weekday: number, random: Random) => {
  if (weekday >= 6)
    return { stretches: [random.between(45, 90)], breaks: [0], full: false };
  if (weekday === 5)
    return {
      stretches: [random.between(50, 90), random.between(50, 90)],
      breaks: [0, random.between(16, 30)],
      full: false,
    };
  const long = weekday === 2 || weekday === 4;
  const count = long
    ? 3 + Math.floor(random.next() * 2)
    : 2 + Math.floor(random.next() * 2);
  const longest = long ? Math.floor(random.next() * count) : -1;
  const stretches = Array.from({ length: count }, (_, index) =>
    index === longest
      ? random.between(150, 190)
      : random.between(long ? 60 : 70, long ? 110 : 130),
  );
  const breaks = stretches.map((_, index) =>
    index ? random.between(15, 30) : 0,
  );
  return { stretches, breaks, full: true };
};

/**
 * Builds the history rows (no database access).
 *
 * @param userId - Whose history.
 * @param now - Moment of the seed or reset; the history ends there (today is partial).
 * @param timeZone - The user's zone.
 * @returns Read facts and day roll-ups.
 */
export const buildDemoHistory = (
  userId: string,
  now: Date,
  timeZone: string,
): GeneratedHistory => {
  const { historyDays, historySeed } = SERVER_CONFIG.stats;
  const today = localParts(now, timeZone).date;
  const firstDay = addDays(today, -historyDays);
  const random = createRandom(`${historySeed}:${today}`);
  const leaveStart = Math.floor(random.between(0.3, 0.5) * historyDays);
  const priorsBlock = Math.floor(random.between(0.62, 0.8) * historyDays);
  const episodes = planEpisodes(historyDays, random);
  const weekLoad: number[] = [];
  const weekSpeed: number[] = [];
  const reads: GeneratedHistory["reads"] = [];
  const days: GeneratedHistory["days"] = [];
  for (let offset = 0; offset <= historyDays; offset += 1) {
    const date = addDays(firstDay, offset);
    const isToday = offset === historyDays;
    const progress = offset / historyDays;
    const weekday = new Date(`${date}T12:00:00Z`).getUTCDay() || 7;
    const onLeave = offset >= leaveStart && offset < leaveStart + 7;
    const week = Math.floor(offset / 7);
    weekLoad[week] ??= Math.exp(random.normal() * 0.22);
    weekSpeed[week] ??= Math.exp(random.normal() * 0.08);
    const slump = within(offset, episodes.slump);
    const overload = within(offset, episodes.overload);
    const fatigue = within(offset, episodes.fatigue);
    const lateNight = episodes.lateNights.has(offset);
    const improving = within(offset, episodes.improving)
      ? (offset - episodes.improving[0]) / 34
      : offset >= episodes.improving[1]
        ? 1
        : null;
    const worked =
      random.next() < (overload && weekday === 6 ? 0.9 : WORK_CHANCE[weekday]);
    if (!isToday && (onLeave || !worked)) continue;
    const dayLoad =
      weekLoad[week] *
      Math.exp(random.normal() * 0.18) *
      (slump ? 0.6 : overload ? 1.3 : 1);
    const daySpeed =
      weekSpeed[week] *
      Math.exp(random.normal() * 0.07) *
      (slump ? 1.22 : overload ? 1.06 : fatigue ? 1.1 : 1) *
      (improving === null ? 1 : 1.12 - 0.26 * improving);
    const afterLeave = offset >= leaveStart + 7 && offset < leaveStart + 21;
    const cervicalShare =
      progress < 1 / 3 ? 0.2 : progress < 2 / 3 ? 0.4 : 0.25;
    const morePriors = offset >= priorsBlock && offset < priorsBlock + 21;
    const month = Number(date.slice(5, 7));
    const plan = planDay(isToday ? Math.min(weekday, 4) : weekday, random);
    plan.stretches = plan.stretches.map((length) =>
      Math.min(240, Math.max(30, length * Math.min(1.5, dayLoad))),
    );
    if (overload && plan.full) {
      plan.stretches.push(random.between(70, 110));
      plan.breaks.push(random.between(8, 15));
      plan.breaks = plan.breaks.map((length) => length * 0.6);
    }
    if (fatigue && !isToday) {
      plan.stretches = plan.full
        ? [random.between(190, 250), random.between(120, 180)]
        : [random.between(150, 200)];
      plan.breaks = plan.stretches.map((_, index) =>
        index ? random.between(5, 12) : 0,
      );
    }
    if ((lateNight || (overload && plan.full)) && !isToday) {
      plan.stretches.push(random.between(60, 110));
      plan.breaks.push(0);
    }
    const eveningStart = Math.round(
      (lateNight ? 21 : 19.5) * 60 + random.between(0, 40),
    );
    let minute = Math.round(
      (weekday >= 6 ? 9.5 * 60 : 8 * 60) +
        random.normal() * 20 +
        (weekday === 1 ? 15 : 0) +
        (month === 12 || month <= 2 ? 20 : 0) +
        (isToday ? 25 : 0),
    );
    const dayEnd =
      minute +
      plan.stretches.reduce((total, length) => total + length, 0) +
      plan.breaks.reduce((total, length) => total + length, 0) +
      (plan.full ? 30 : 0);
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
    let lunchTaken = !plan.full;
    for (const [bout, boutLength] of plan.stretches.entries()) {
      if (localMoment(date, minute, timeZone) > now) break;
      if (bout > 0) {
        const lunch = !lunchTaken && minute >= 11.75 * 60;
        if (lunch) lunchTaken = true;
        const evening =
          bout === plan.stretches.length - 1 &&
          (lateNight || (overload && plan.full)) &&
          !isToday;
        const pause = Math.round(
          evening
            ? Math.max(20, eveningStart - minute)
            : lunch && !fatigue
              ? random.between(35, 60)
              : plan.breaks[bout],
        );
        minute += pause;
        day.breakCount += 1;
        day.breakMs += pause * 60_000;
      }
      const boutId = random.uuid();
      const boutStart = minute;
      let position = 0;
      const boutOpenings: Date[] = [];
      while (minute - boutStart < boutLength && minute < LAST_MINUTE) {
        position += 1;
        const minutesIntoBout = minute - boutStart;
        const hour = Math.floor(minute / 60);
        const ageYears = Math.round(random.between(24, 88));
        const roll =
          random.next() * (morePriors ? 0.6 : 1) + (morePriors ? 0.4 : 0);
        const priors =
          roll < 0.4
            ? 0
            : roll < 0.7
              ? 1
              : roll < 0.88
                ? 2
                : 3 + Math.floor(random.next() * 2);
        const region = random.next() < cervicalShare ? "cervical" : "lumbar";
        const findingLevels = Math.min(
          6,
          Math.floor(
            -Math.log(1 - random.next()) * (0.7 + (ageYears - 24) / 32),
          ),
        );
        const words = Math.round(
          120 + 42 * findingLevels + random.between(-20, 60),
        );
        const keyImages = Math.min(
          4,
          Math.floor(findingLevels * 0.5 + random.next() * 1.5),
        );
        const rush = minute >= dayEnd - 45;
        const middayPeak =
          (hour >= 10 && hour < 12) || (hour >= 14 && hour < 16);
        const interrupted = random.next() < (middayPeak ? 0.3 : 0.18);
        const sittings = interrupted ? (random.next() < 0.2 ? 3 : 2) : 1;
        const heavy = random.next() < (interrupted ? 0.06 : 0.012);
        const setAsideBack =
          interrupted &&
          boutOpenings.length >= 2 &&
          random.next() < (overload ? 0.6 : middayPeak ? 0.45 : 0.25)
            ? 1 + Math.floor(random.next() * 2)
            : 0;
        let activeMinutes =
          5.4 *
          1.09 ** findingLevels *
          (1 + 0.1 * Math.min(priors, 3)) *
          (ageYears >= 75 ? 1.12 : ageYears >= 60 ? 1.05 : 1) *
          (region === "cervical" ? 1.18 - 0.1 * progress : 1) *
          hourFactor(hour) *
          (1 + (fatigue ? 0.006 : 0.003) * minutesIntoBout) *
          (hour >= 21 ? 1.15 : 1) *
          daySpeed *
          (afterLeave ? 1.08 : 1) *
          (rush ? 0.93 : 1) *
          (isToday && hour >= 11 ? 0.86 : 1) *
          Math.exp(random.normal() * 0.2);
        let extraWallMinutes = 0;
        for (let sitting = 1; sitting < sittings; sitting += 1) {
          extraWallMinutes += random.between(3, 12);
          activeMinutes *= 1 + random.between(0.08, 0.15);
        }
        if (heavy) activeMinutes *= random.between(2.5, 4);
        const activeMs = Math.round(activeMinutes * 60_000);
        const workMs = Math.round(
          activeMs * random.between(1.05, 1.25) + extraWallMinutes * 60_000,
        );
        const resumedAt = localMoment(date, minute, timeZone);
        const signedAt = new Date(resumedAt.getTime() + workMs);
        if (signedAt > now) break;
        // A set-aside case was opened just before an earlier case of the stretch and finished now.
        const openedAt = setAsideBack
          ? new Date(
              boutOpenings[boutOpenings.length - setAsideBack].getTime() -
                30_000,
            )
          : resumedAt;
        const wallMs = signedAt.getTime() - openedAt.getTime();
        boutOpenings.push(resumedAt);
        const risk =
          0.06 + 0.07 * Math.min(1, minutesIntoBout / 120) + (rush ? 0.03 : 0);
        const flagged = random.next() < risk;
        const lateralityShare =
          SECOND_LOOK_SHARES.laterality * (1.3 - 0.6 * progress);
        const kindRoll = random.next();
        const kind = !flagged
          ? null
          : kindRoll < lateralityShare
            ? "laterality"
            : kindRoll < lateralityShare + SECOND_LOOK_SHARES.refused
              ? "refused"
              : kindRoll < 0.95
                ? "reopen"
                : "conflict";
        const keptShare = Math.min(
          0.98,
          Math.max(
            0.2,
            (region === "cervical"
              ? 0.62 + (progress >= 0.5 ? 0.08 : 0)
              : 0.8) -
              0.04 * findingLevels +
              random.normal() * 0.05,
          ),
        );
        const prefillWordCount = Math.round(words * random.between(0.85, 1.05));
        const openRate = 0.9 - 0.25 * Math.min(1, minutesIntoBout / 120);
        const local = localParts(signedAt, timeZone);
        reads.push({
          id: random.uuid(),
          userId,
          caseId: null,
          openedAt,
          signedAt,
          activeMs,
          wallMs,
          intervalCount: sittings,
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
          lateralityFlags: kind === "laterality" ? 1 : 0,
          aiSuggestionsAccepted:
            random.next() < 0.9 * (1 - keptShare)
              ? 1 + Math.floor(random.next() * 2)
              : 0,
          validationFailures: kind === "refused" ? 1 : 0,
          reopenedDuringHold: kind === "reopen",
          conflicts: kind === "conflict" ? 1 : 0,
          prefillWordCount,
          prefillKeptWords: Math.round(prefillWordCount * keptShare),
          findingLevels,
          priorsViewed:
            priors > 0 && random.next() < openRate
              ? 1 + Math.floor(random.next() * priors)
              : 0,
        });
        day.casesSigned += 1;
        day.activeMs += activeMs;
        day.firstActivityAt ??= openedAt;
        day.lastActivityAt = signedAt;
        minute += workMs / 60_000 + random.between(0.5, 2);
      }
      if (minute === boutStart) continue;
      day.boutCount += 1;
      day.longestBoutMs = Math.max(
        day.longestBoutMs,
        Math.round((minute - boutStart) * 60_000),
      );
    }
    if (day.casesSigned) days.push({ userId, date, ...day });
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
