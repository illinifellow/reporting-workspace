/**
 * @file The statistics rules the screen and the server share, declared once: the periods (`?range=`)
 * with their length in days (`modules/stats/shared.yaml`) and the kinds of second look a signed read
 * can carry.
 */
import { z } from "zod";
import { parseConfig } from "@/config";
import rawShared from "@/modules/stats/shared.yaml";

/** Periods the statistics answer. */
export const STATS_RANGES = ["today", "week", "month", "6months"] as const;

/** One period. */
export type StatsRange = (typeof STATS_RANGES)[number];

/** Each period's length in days. */
export const STATS_RANGE_DAYS: Readonly<Record<StatsRange, number>> =
  parseConfig(
    z
      .object({
        rangeDays: z
          .object({
            today: z.number().int().positive(),
            week: z.number().int().positive(),
            month: z.number().int().positive(),
            "6months": z.number().int().positive(),
          })
          .strict(),
      })
      .strict(),
    rawShared,
    "modules/stats/shared.yaml",
  ).rangeDays;

/** Kinds of second look a signed read can carry. */
export const SECOND_LOOK_KINDS = [
  "reopened",
  "refused",
  "laterality",
  "conflict",
] as const;

/** One kind of second look. */
export type SecondLookKind = (typeof SECOND_LOOK_KINDS)[number];
