/**
 * `GET /api/stats/*`: the radiologist's personal statistics, read from facts and roll-ups only.
 */
import { z } from "zod";
import { createEndpoint, defineRoute } from "@/server/http/route";
import {
  errorResponse,
  SESSION_ERRORS,
  TIMESTAMP_SCHEMA,
  UUID_SCHEMA,
} from "@/server/http/schemas";
import {
  readBouts,
  readDaily,
  readFactors,
  readFatigue,
  readHeatmap,
  readSpeed,
  readSummary,
  STATS_RANGES,
  type StatsRange,
} from "@/server/stats/service";

/** `?range=` of every ranged statistics route. */
const RANGE_QUERY = z
  .object({
    range: z
      .enum(Object.keys(STATS_RANGES) as [StatsRange, ...StatsRange[]])
      .default("month"),
  })
  .strict();

/** A local date. */
const DATE = z.iso.date();

/** A resolved window. */
const WINDOW = z
  .object({ from: DATE, to: DATE, timeZone: z.string() })
  .strict();

/** A non-negative number (counts, milliseconds). */
const AMOUNT = z.number().min(0);

/** Reads and their active-time median. */
const READ_GROUP = { reads: AMOUNT, medianActiveMs: AMOUNT };

/** Errors of statistics reads. */
const STATS_ERRORS = {
  422: errorResponse("Query does not match the schema (VALIDATION_FAILED)."),
  ...SESSION_ERRORS,
};

/**
 * Declares one ranged statistics route.
 *
 * @param name - Path segment and id suffix.
 * @param summary - OpenAPI summary.
 * @param schema - Response body schema.
 * @param read - Service reader.
 * @returns The route.
 */
const rangedRoute = <TSchema extends z.ZodType>(
  name: string,
  summary: string,
  schema: TSchema,
  read: (
    database: Parameters<typeof readSummary>[0],
    userId: string,
    range: StatsRange,
    now: Date,
  ) => Promise<unknown>,
) =>
  defineRoute({
    id: `stats.${name}`,
    method: "GET",
    path: `/api/stats/${name}`,
    summary,
    tags: ["stats"],
    access: { kind: "session", capability: "stats.own" },
    rateLimit: { routeClass: "read", by: "user" },
    query: RANGE_QUERY,
    responses: { 200: { description: summary, schema }, ...STATS_ERRORS },
    handler: async ({ query, session, database, now }) => ({
      status: 200,
      body: await read(database, session.userId, query.range, now),
    }),
  });

/** `GET /api/stats/summary`. */
export const summaryRoute = rangedRoute(
  "summary",
  "Today against the median of the previous 30 worked days, and totals of the range.",
  z
    .object({
      range: WINDOW,
      today: z
        .object({
          date: DATE,
          casesSigned: AMOUNT,
          activeMs: AMOUNT,
          longestBoutMs: AMOUNT,
          medianActiveMs: AMOUNT,
        })
        .strict(),
      baseline: z
        .object({
          days: AMOUNT,
          casesSigned: AMOUNT,
          activeMs: AMOUNT,
          longestBoutMs: AMOUNT,
          medianActiveMs: AMOUNT,
        })
        .strict(),
      totals: z
        .object({
          reads: AMOUNT,
          activeMs: AMOUNT,
          medianActiveMs: AMOUNT,
          p90ActiveMs: AMOUNT,
          medianWallMs: AMOUNT,
          daysWorked: AMOUNT,
        })
        .strict(),
    })
    .strict(),
  readSummary,
);

/** `GET /api/stats/daily`. */
export const dailyRoute = rangedRoute(
  "daily",
  "Day roll-ups of the range (calendar) and the weekly trend.",
  z
    .object({
      range: WINDOW,
      days: z.array(
        z
          .object({
            date: DATE,
            casesSigned: AMOUNT,
            activeMs: AMOUNT,
            boutCount: AMOUNT,
            longestBoutMs: AMOUNT,
            breakCount: AMOUNT,
            breakMs: AMOUNT,
          })
          .strict(),
      ),
      weeks: z.array(
        z
          .object({
            weekStart: DATE,
            ...READ_GROUP,
            activeMs: AMOUNT,
            flagged: AMOUNT,
          })
          .strict(),
      ),
    })
    .strict(),
  readDaily,
);

/** `GET /api/stats/heatmap`. */
export const heatmapRoute = rangedRoute(
  "heatmap",
  "Reads by local weekday (ISO 1 Monday … 7 Sunday) and hour.",
  z
    .object({
      range: WINDOW,
      cells: z.array(
        z
          .object({
            weekday: z.number().int().min(1).max(7),
            hour: z.number().int().min(0).max(23),
            ...READ_GROUP,
          })
          .strict(),
      ),
    })
    .strict(),
  readHeatmap,
);

/** `GET /api/stats/speed`. */
export const speedRoute = rangedRoute(
  "speed",
  "Active time per read by local hour and by the read's number within its work stretch (15 = 15 and more).",
  z
    .object({
      range: WINDOW,
      byHour: z.array(
        z
          .object({
            hour: z.number().int().min(0).max(23),
            ...READ_GROUP,
            p90ActiveMs: AMOUNT,
          })
          .strict(),
      ),
      byPosition: z.array(
        z.object({ position: z.number().int().min(1), ...READ_GROUP }).strict(),
      ),
    })
    .strict(),
  readSpeed,
);

/** `GET /api/stats/fatigue`. */
export const fatigueRoute = rangedRoute(
  "fatigue",
  "Active time per read and error signals by minutes of continuous work.",
  z
    .object({
      range: WINDOW,
      bucketMinutes: z.number().int().min(1),
      buckets: z.array(
        z
          .object({
            fromMinute: AMOUNT,
            ...READ_GROUP,
            flagged: AMOUNT,
            reopened: AMOUNT,
            lateralityFlags: AMOUNT,
            validationFailures: AMOUNT,
            aiSuggestionsAccepted: AMOUNT,
            conflicts: AMOUNT,
          })
          .strict(),
      ),
    })
    .strict(),
  readFatigue,
);

/** One factor's groups. */
const FACTOR = z.array(
  z.object({ group: z.string(), ...READ_GROUP, p90ActiveMs: AMOUNT }).strict(),
);

/** `GET /api/stats/factors`. */
export const factorsRoute = rangedRoute(
  "factors",
  "Active time per read by priors, age band, region, report length and key images.",
  z
    .object({
      range: WINDOW,
      priors: FACTOR,
      age: FACTOR,
      region: FACTOR,
      words: FACTOR,
      keyImages: FACTOR,
    })
    .strict(),
  readFactors,
);

/** `GET /api/stats/bouts`. */
export const boutsRoute = defineRoute({
  id: "stats.bouts",
  method: "GET",
  path: "/api/stats/bouts",
  summary: "Work stretches and breaks of one local day.",
  tags: ["stats"],
  access: { kind: "session", capability: "stats.own" },
  rateLimit: { routeClass: "read", by: "user" },
  query: z.object({ date: DATE }).strict(),
  responses: {
    200: {
      description: "Bouts in time order and the breaks between them.",
      schema: z
        .object({
          date: DATE,
          timeZone: z.string(),
          bouts: z.array(
            z
              .object({
                boutId: UUID_SCHEMA.nullable(),
                startedAt: TIMESTAMP_SCHEMA,
                endedAt: TIMESTAMP_SCHEMA,
                activeMs: AMOUNT,
                reads: AMOUNT,
              })
              .strict(),
          ),
          breaks: z.array(
            z
              .object({
                startedAt: TIMESTAMP_SCHEMA,
                endedAt: TIMESTAMP_SCHEMA,
                durationMs: AMOUNT,
              })
              .strict(),
          ),
        })
        .strict(),
    },
    ...STATS_ERRORS,
  },
  handler: async ({ query, session, database }) => ({
    status: 200,
    body: await readBouts(database, session.userId, query.date),
  }),
});

/** Endpoints of `pages/api/stats/*.ts`, by file name. */
export const statsEndpoints = {
  summary: createEndpoint([summaryRoute]),
  daily: createEndpoint([dailyRoute]),
  heatmap: createEndpoint([heatmapRoute]),
  speed: createEndpoint([speedRoute]),
  fatigue: createEndpoint([fatigueRoute]),
  factors: createEndpoint([factorsRoute]),
  bouts: createEndpoint([boutsRoute]),
};
