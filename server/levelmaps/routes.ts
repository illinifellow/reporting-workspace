/**
 * `GET /api/cases/{id}/level-maps`: the vertebra and level labels of every series of a case's
 * studies (target and priors), in patient coordinates.
 *
 * The viewer draws them over each slice and names the level of a captured key image; the labels
 * come from `series_level_maps`, one row per series that has a map.
 */
import { inArray } from "drizzle-orm";
import { z } from "zod";
import { getCaseDetail } from "@/server/cases/service";
import type { Database } from "@/server/db";
import { seriesLevelMaps } from "@/server/db/schema";
import { createEndpoint, defineRoute } from "@/server/http/route";
import {
  errorResponse,
  SESSION_ERRORS,
  CASE_ID_SCHEMA,
} from "@/server/http/schemas";

/** One label: a vertebra or a disc level, at its position in patient coordinates (mm, LPS). */
const LEVEL_LABEL_SCHEMA = z
  .object({
    label: z.string(),
    kind: z.enum(["vertebra", "level"]),
    position: z.tuple([z.number(), z.number(), z.number()]),
  })
  .strict();

/** The level map of one series. */
const LEVEL_MAP_SCHEMA = z
  .object({
    studyInstanceUid: z.string(),
    seriesInstanceUid: z.string(),
    labels: z.array(LEVEL_LABEL_SCHEMA),
  })
  .strict();

/** A series level map as the route returns it. */
export type LevelMapRow = z.infer<typeof LEVEL_MAP_SCHEMA>;

/**
 * Reads the level maps of the given studies.
 *
 * @param database - Database.
 * @param studyUids - StudyInstanceUIDs; empty yields nothing.
 * @returns One map per series with a map, labels validated (a malformed stored row throws).
 * @throws {z.ZodError} When a stored row does not match the label schema.
 */
export const readLevelMaps = async (
  database: Database,
  studyUids: readonly string[],
): Promise<LevelMapRow[]> => {
  if (!studyUids.length) return [];
  const rows = await database
    .select({
      studyInstanceUid: seriesLevelMaps.studyInstanceUid,
      seriesInstanceUid: seriesLevelMaps.seriesInstanceUid,
      labels: seriesLevelMaps.labels,
    })
    .from(seriesLevelMaps)
    .where(inArray(seriesLevelMaps.studyInstanceUid, [...studyUids]));
  return rows.map((row) => LEVEL_MAP_SCHEMA.parse(row));
};

/** `GET /api/cases/{id}/level-maps`. */
export const levelMapsRoute = defineRoute({
  id: "cases.levelMaps",
  method: "GET",
  path: "/api/cases/{id}/level-maps",
  summary:
    "Vertebra and level labels of every series of the case's target and prior studies.",
  tags: ["cases"],
  access: { kind: "session", capability: "cases.read" },
  rateLimit: { routeClass: "read", by: "user" },
  params: z.object({ id: CASE_ID_SCHEMA }).strict(),
  responses: {
    200: {
      description: "The level maps.",
      schema: z.object({ levelMaps: z.array(LEVEL_MAP_SCHEMA) }).strict(),
    },
    404: errorResponse("Unknown case (NOT_FOUND)."),
    ...SESSION_ERRORS,
    403: errorResponse(
      "Another user's case (CASE_FORBIDDEN), the role lacks the capability (FORBIDDEN_ROLE) or a foreign Origin.",
    ),
  },
  handler: async ({ params, session, database, now }) => {
    const detail = await getCaseDetail(
      database,
      params.id,
      session.userId,
      now,
    );
    const studyUids = [detail.target, ...detail.priors].map(
      (study) => study.studyInstanceUid,
    );
    return {
      status: 200,
      body: { levelMaps: await readLevelMaps(database, studyUids) },
    };
  },
});

/** Endpoint of `pages/api/cases/[id]/level-maps.ts`. */
export const levelMapsEndpoint = createEndpoint([levelMapsRoute]);
