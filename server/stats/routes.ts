/**
 * `GET /api/stats/*`: the radiologist's personal statistics, read from facts and roll-ups only.
 */
import { z } from "zod";
import { createEndpoint, defineRoute } from "@/server/http/route";
import {
  errorResponse,
  SESSION_ERRORS,
  TIMESTAMP_SCHEMA,
  CASE_ID_SCHEMA,
  UUID_SCHEMA,
} from "@/server/http/schemas";
import { SECOND_LOOK_KINDS } from "@/server/stats/metrics";
import {
  readBouts,
  readPace,
  readReporting,
  readSecondLooks,
  readSpeed,
  readWorkload,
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
    database: Parameters<typeof readSpeed>[0],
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

/** A duration or count that can be missing (no model, no reads). */
const NULLABLE_AMOUNT = AMOUNT.nullable();

/** Step of a period's time axis. */
const STEP = z.enum(["day", "week"]);

/** Spread of active time of a group of reads. */
const SPREAD = z
  .object({ reads: AMOUNT, p25Ms: AMOUNT, medianMs: AMOUNT, p75Ms: AMOUNT })
  .strict();

/** Reads by minutes of continuous work. */
const BY_STRETCH = z.array(
  z
    .object({
      fromMinute: AMOUNT,
      reads: AMOUNT,
      medianActiveMs: AMOUNT,
      secondLooks: AMOUNT,
    })
    .strict(),
);

/** `GET /api/stats/pace`. */
export const paceRoute = defineRoute({
  id: "stats.pace",
  method: "GET",
  path: "/api/stats/pace",
  summary:
    "Today's cumulative signed reads by clock time against the usual band of the previous worked days, and today's figures against the usual ones by this time of day.",
  tags: ["stats"],
  access: { kind: "session", capability: "stats.own" },
  rateLimit: { routeClass: "read", by: "user" },
  responses: {
    200: {
      description: "Curves and figures; minutes are since local midnight.",
      schema: z
        .object({
          range: WINDOW,
          nowMinute: AMOUNT,
          frame: z.tuple([AMOUNT, AMOUNT]),
          baselineDays: AMOUNT,
          usual: z.array(
            z
              .object({
                minute: AMOUNT,
                p25: AMOUNT,
                median: AMOUNT,
                p75: AMOUNT,
              })
              .strict(),
          ),
          today: z.array(z.object({ minute: AMOUNT, cases: AMOUNT }).strict()),
          figures: z
            .object({
              cases: AMOUNT,
              usualCases: AMOUNT,
              activeMs: AMOUNT,
              usualActiveMs: AMOUNT,
              medianActiveMs: AMOUNT,
              usualMedianActiveMs: AMOUNT,
              stretchMs: AMOUNT,
            })
            .strict(),
        })
        .strict(),
    },
    ...SESSION_ERRORS,
  },
  handler: async ({ session, database, now }) => ({
    status: 200,
    body: await readPace(database, session.userId, now),
  }),
});

/** `GET /api/stats/speed`. */
export const speedRoute = rangedRoute(
  "speed",
  "Median actual against expected minutes per day or week (expected = the reader's own median for the read's case mix), active time by local hour, by minutes of continuous work and by region (to the 90th percentile), reads in one sitting against interrupted ones, cases set aside and finished later, and cases per active hour against the reader's earlier history.",
  z
    .object({
      range: WINDOW,
      step: STEP,
      series: z.array(
        z
          .object({
            key: DATE,
            reads: AMOUNT,
            medianActiveMs: AMOUNT,
            medianExpectedMs: NULLABLE_AMOUNT,
          })
          .strict(),
      ),
      byHour: z.array(
        z
          .object({ hour: z.number().int().min(0).max(23), ...SPREAD.shape })
          .strict(),
      ),
      bucketMinutes: z.number().int().min(1),
      byStretch: BY_STRETCH,
      sittings: z
        .object({
          reads: AMOUNT,
          oneSitting: AMOUNT,
          one: SPREAD,
          interrupted: SPREAD,
          costMs: z.number().nullable(),
          medianIdleMs: AMOUNT,
        })
        .strict(),
      byRegion: z.array(
        z
          .object({
            region: z.string(),
            reads: AMOUNT,
            p25Ms: AMOUNT,
            medianMs: AMOUNT,
            p90Ms: AMOUNT,
          })
          .strict(),
      ),
      setAside: z
        .object({
          reads: AMOUNT,
          setAside: AMOUNT,
          forOtherCases: AMOUNT,
          overBreak: AMOUNT,
          medianAwayMs: AMOUNT,
        })
        .strict(),
      perHour: z
        .object({
          reads: AMOUNT,
          activeMs: AMOUNT,
          usual: z.object({ reads: AMOUNT, activeMs: AMOUNT }).strict(),
          steps: z.array(
            z.object({ key: DATE, reads: AMOUNT, activeMs: AMOUNT }).strict(),
          ),
        })
        .strict(),
    })
    .strict(),
  readSpeed,
);

/** `GET /api/stats/secondlooks`. */
export const secondLooksRoute = rangedRoute(
  "secondlooks",
  "Signed reads that needed a second look (reopened during hold, Sign refused by a check, laterality remark open at Sign, version conflict): totals, per day or week, per kind and by minutes of continuous work.",
  z
    .object({
      range: WINDOW,
      step: STEP,
      reads: AMOUNT,
      flagged: AMOUNT,
      steps: z.array(
        z.object({ key: DATE, reads: AMOUNT, flagged: AMOUNT }).strict(),
      ),
      kinds: z.array(
        z
          .object({
            kind: z.enum(SECOND_LOOK_KINDS),
            count: AMOUNT,
          })
          .strict(),
      ),
      bucketMinutes: z.number().int().min(1),
      byStretch: BY_STRETCH,
    })
    .strict(),
  readSecondLooks,
);

/** Words of the prefilled draft and how many were kept. */
const DRAFT_TOTAL = { reads: AMOUNT, prefilled: AMOUNT, kept: AMOUNT };

/** `GET /api/stats/reporting`. */
export const reportingRoute = rangedRoute(
  "reporting",
  "Share of the prefilled draft kept at Sign (per day or week and per region), AI suggestions applied, minutes each case factor adds against the typical case, the slowest reads, and priors opened.",
  z
    .object({
      range: WINDOW,
      step: STEP,
      reads: AMOUNT,
      draft: z
        .object({
          ...DRAFT_TOTAL,
          steps: z.array(z.object({ key: DATE, ...DRAFT_TOTAL }).strict()),
          regions: z.array(
            z.object({ region: z.string(), ...DRAFT_TOTAL }).strict(),
          ),
          suggestionsAccepted: AMOUNT,
        })
        .strict(),
      factors: z.array(
        z
          .object({
            factor: z.string(),
            level: z.string(),
            reads: AMOUNT,
            deltaMs: z.number(),
          })
          .strict(),
      ),
      slowest: z.array(
        z
          .object({
            caseId: CASE_ID_SCHEMA.nullable(),
            date: DATE,
            region: z.string(),
            priors: AMOUNT,
            activeMs: AMOUNT,
            sittings: AMOUNT,
          })
          .strict(),
      ),
      priors: z
        .object({
          withPriors: AMOUNT,
          opened: AMOUNT,
          steps: z.array(
            z
              .object({ key: DATE, withPriors: AMOUNT, opened: AMOUNT })
              .strict(),
          ),
        })
        .strict(),
    })
    .strict(),
  readReporting,
);

/** `GET /api/stats/workload`. */
export const workloadRoute = rangedRoute(
  "workload",
  "Each day's work stretches on the clock (minutes since local midnight), the roll-ups of worked days, weekly totals and cases signed per local hour.",
  z
    .object({
      range: WINDOW,
      days: z.array(
        z
          .object({
            date: DATE,
            stretches: z.array(
              z
                .object({
                  from: AMOUNT,
                  to: AMOUNT,
                  reads: AMOUNT,
                  activeMs: AMOUNT,
                })
                .strict(),
            ),
          })
          .strict(),
      ),
      rollups: z.array(
        z
          .object({ date: DATE, casesSigned: AMOUNT, activeMs: AMOUNT })
          .strict(),
      ),
      weeks: z.array(
        z.object({ key: DATE, reads: AMOUNT, activeMs: AMOUNT }).strict(),
      ),
      hours: z.array(AMOUNT).length(24),
    })
    .strict(),
  readWorkload,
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
  pace: createEndpoint([paceRoute]),
  speed: createEndpoint([speedRoute]),
  secondlooks: createEndpoint([secondLooksRoute]),
  reporting: createEndpoint([reportingRoute]),
  workload: createEndpoint([workloadRoute]),
  bouts: createEndpoint([boutsRoute]),
};
