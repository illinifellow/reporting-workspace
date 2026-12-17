/**
 * The Stats module's config: section order, periods, the periods each chart is drawn for, the
 * thin-bin and rate rules, the frame of the day charts, axis tick rules, colour steps and every
 * chart's geometry.
 */
import { z } from "zod";
import { parseConfig } from "@/config";
import rawConfig from "@/modules/stats/config.yaml";
import { STATS_RANGES } from "@/modules/stats/shared";

/** Sub-screens of Stats. */
export const STATS_SECTIONS = [
  "today",
  "speed",
  "secondlooks",
  "reporting",
  "workload",
] as const;

/** One sub-screen. */
export type StatsSection = (typeof STATS_SECTIONS)[number];

export { STATS_RANGES, type StatsRange } from "@/modules/stats/shared";

/** A local hour. */
const HOUR = z.number().int().min(0).max(24);

/** A non-negative pixel length. */
const PIXELS = z.number().min(0);

/** A positive number. */
const POSITIVE = z.number().positive();

/** Periods a chart is drawn for. */
const RANGE_LIST = z.array(z.enum(STATS_RANGES)).min(1);

/** Validated `config.yaml`. */
export const STATS_CONFIG = parseConfig(
  z
    .object({
      sections: z.array(z.enum(STATS_SECTIONS)).min(1),
      ranges: z.array(z.enum(STATS_RANGES)).min(1),
      defaultRange: z.enum(STATS_RANGES),
      chartRanges: z
        .object({
          trend: RANGE_LIST,
          rateTrend: RANGE_LIST,
          stretch: RANGE_LIST,
          dayRows: RANGE_LIST,
          calendar: RANGE_LIST,
        })
        .strict(),
      minBinReads: z.number().int().min(1),
      minRateReads: z.number().int().min(1),
      dayStartHour: HOUR,
      dayEndHour: HOUR,
      longSpanDays: z.number().int().min(1),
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
      lateHour: z.number().int().min(0).max(23),
      longStretchMinutes: z.number().positive(),
      dayRowsCompactAfter: z.number().int().min(1),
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
          segmentGap: PIXELS,
          barRadius: PIXELS,
          valueTicks: z.number().int().min(1),
          tickSpacing: POSITIVE,
          mostDateTicks: z.number().int().min(2),
          labelOffset: PIXELS,
          endLabelRoom: PIXELS,
          endLabelGap: PIXELS,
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
          timeline: z
            .object({
              top: PIXELS,
              bar: POSITIVE,
              compactBar: POSITIVE,
              rowGap: PIXELS,
              labelWidth: PIXELS,
              side: PIXELS,
              labelMinWidth: POSITIVE,
              hourPitch: POSITIVE,
            })
            .strict(),
          ranges: z.object({ maxMark: POSITIVE, labelRoom: PIXELS }).strict(),
          rows: z
            .object({
              row: POSITIVE,
              label: PIXELS,
              count: PIXELS,
              value: PIXELS,
              dot: POSITIVE,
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
              "pace",
              "timeline",
              "lines",
              "ranges",
              "columns",
              "calendar",
              "trend",
              "rows",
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
