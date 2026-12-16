/**
 * The Stats module's config: section order, periods, the frame of the day charts, axis tick rules,
 * colour steps and every chart's geometry.
 */
import { z } from "zod";
import { parseConfig } from "@/config";
import rawConfig from "@/modules/stats/config.yaml";

/** Sub-screens of Stats. */
export const STATS_SECTIONS = [
  "overview",
  "fatigue",
  "today",
  "slower",
] as const;

/** One sub-screen. */
export type StatsSection = (typeof STATS_SECTIONS)[number];

/** Periods the API answers (`?range=`). */
export const STATS_RANGES = ["today", "week", "month", "6months"] as const;

/** One period. */
export type StatsRange = (typeof STATS_RANGES)[number];

/** A local hour. */
const HOUR = z.number().int().min(0).max(24);

/** A non-negative pixel length. */
const PIXELS = z.number().min(0);

/** A positive number. */
const POSITIVE = z.number().positive();

/** Validated `config.yaml`. */
export const STATS_CONFIG = parseConfig(
  z
    .object({
      sections: z.array(z.enum(STATS_SECTIONS)).min(1),
      ranges: z.array(z.enum(STATS_RANGES)).min(1),
      defaultRange: z.enum(STATS_RANGES),
      typicalRange: z.enum(STATS_RANGES),
      dayStartHour: z.number().int().min(0).max(23),
      dayEndHour: z.number().int().min(1).max(24),
      workingDays: z.number().int().min(1).max(200),
      longSpanDays: z.number().int().min(1),
      emptyHeatmapHours: z.tuple([HOUR, HOUR]),
      minuteTicks: z
        .object({
          step: POSITIVE,
          longStep: POSITIVE,
          longAfter: POSITIVE,
          minSpan: POSITIVE,
        })
        .strict(),
      hourTickEvery: z.number().int().min(1),
      meterHeadroom: z.number().min(1),
      colourSteps: z.number().int().min(1).max(4),
      chart: z
        .object({
          margin: z
            .object({
              top: PIXELS,
              right: PIXELS,
              bottom: PIXELS,
              left: PIXELS,
            })
            .strict(),
          axisTitleRoom: PIXELS,
          maxBar: POSITIVE,
          maxStack: POSITIVE,
          segmentGap: PIXELS,
          barRadius: PIXELS,
          valueTicks: z.number().int().min(1),
          tickSpacing: POSITIVE,
          labelOffset: PIXELS,
          endLabelRoom: PIXELS,
          markerRadius: POSITIVE,
          calendar: z
            .object({
              left: PIXELS,
              top: PIXELS,
              gap: PIXELS,
              minCell: POSITIVE,
              maxCell: POSITIVE,
              radius: PIXELS,
            })
            .strict(),
          heatmap: z
            .object({
              left: PIXELS,
              top: PIXELS,
              gap: PIXELS,
              row: POSITIVE,
              minPitch: POSITIVE,
              labelPitch: POSITIVE,
              radius: PIXELS,
            })
            .strict(),
          timeline: z
            .object({
              top: PIXELS,
              bar: POSITIVE,
              height: POSITIVE,
              side: PIXELS,
              labelMinWidth: POSITIVE,
              hourPitch: POSITIVE,
            })
            .strict(),
          ranges: z
            .object({
              maxMark: POSITIVE,
              labelRoom: PIXELS,
              captionMinSlot: PIXELS,
            })
            .strict(),
          trend: z
            .object({
              top: PIXELS,
              bottom: PIXELS,
              side: PIXELS,
              endRoom: PIXELS,
              padding: z.number().min(0),
            })
            .strict(),
          heights: z.record(
            z.enum([
              "tiles",
              "calendar",
              "heatmap",
              "columns",
              "lines",
              "stacks",
              "timeline",
              "speed",
              "factor",
              "trend",
            ]),
            POSITIVE,
          ),
        })
        .strict(),
    })
    .strict(),
  rawConfig,
  "modules/stats/config.yaml",
);
