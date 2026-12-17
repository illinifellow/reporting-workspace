/**
 * Profile routes: `GET /api/me`, `PATCH /api/me`.
 *
 * `GET` gives the user, the session's role and its capabilities (the client disables controls the
 * role cannot use and says why). `PATCH` updates the profile fields and the browser's time zone.
 */
import { eq } from "drizzle-orm";
import { z } from "zod";
import { CAPABILITIES, ROLES } from "@/server/config";
import { organizations, users } from "@/server/db/schema";
import { createEndpoint, defineRoute } from "@/server/http/route";
import {
  errorResponse,
  SESSION_ERRORS,
  UUID_SCHEMA,
  ZONE_SCHEMA,
} from "@/server/http/schemas";
import type { Database } from "@/server/db";

/**
 * The professional title as `PATCH /api/me` takes it: trimmed, up to 40 Latin letters, digits,
 * spaces and `. , ' ( ) & / -` ("MD", "MD, PhD", "DO, FACR"); an empty string clears it.
 */
export const TITLE_SCHEMA = z
  .string()
  .trim()
  .max(40)
  .regex(/^[A-Za-z0-9 .,'()&/-]*$/);

/** The organization a profile belongs to: read-only, set only by the boot seed. */
export const ORGANIZATION_SUMMARY_SCHEMA = z
  .object({
    id: UUID_SCHEMA,
    name: z.string(),
    address: z.string(),
    email: z.string(),
    logoUrl: z.string().nullable(),
  })
  .strict();

/**
 * A user profile as the API returns it; `title` is `null` when none is set, `organization` is
 * `null` until the boot seed has put the user into one.
 */
export const PROFILE_SCHEMA = z
  .object({
    id: UUID_SCHEMA,
    displayName: z.string(),
    handle: z.string(),
    title: z.string().nullable(),
    organization: ORGANIZATION_SUMMARY_SCHEMA.nullable(),
    avatarSeed: z.string(),
    timezone: z.string().nullable(),
  })
  .strict();

/** `GET /api/me` answer. */
const ME_RESPONSE_SCHEMA = z
  .object({
    user: PROFILE_SCHEMA,
    role: z.enum(ROLES),
    capabilities: z.array(z.enum(CAPABILITIES)),
    allCapabilities: z.array(z.enum(CAPABILITIES)),
  })
  .strict();

/**
 * Reads the profile.
 *
 * @param database - Database.
 * @param userId - User.
 * @returns The profile.
 */
const readProfile = async (database: Database, userId: string) => {
  const [row] = await database
    .select({
      id: users.id,
      displayName: users.displayName,
      handle: users.handle,
      title: users.title,
      avatarSeed: users.avatarSeed,
      timezone: users.timezone,
      organization: {
        id: organizations.id,
        name: organizations.name,
        address: organizations.address,
        email: organizations.email,
        logoUrl: organizations.logoUrl,
      },
    })
    .from(users)
    .leftJoin(organizations, eq(organizations.id, users.organizationId))
    .where(eq(users.id, userId));
  return (
    row && {
      ...row,
      title: row.title || null,
      organization: row.organization?.id ? row.organization : null,
    }
  );
};

/** `GET /api/me`. */
export const getMeRoute = defineRoute({
  id: "me.get",
  method: "GET",
  path: "/api/me",
  summary: "The signed-in user, the session's role and its capabilities.",
  tags: ["me"],
  access: { kind: "session", capability: null },
  rateLimit: { routeClass: "read", by: "user" },
  responses: {
    200: { description: "Profile and access.", schema: ME_RESPONSE_SCHEMA },
    ...SESSION_ERRORS,
  },
  handler: async ({ session, database }) => ({
    status: 200,
    body: {
      user: await readProfile(database, session.userId),
      role: session.role,
      capabilities: [...session.capabilities],
      allCapabilities: [...CAPABILITIES],
    },
  }),
});

/** `PATCH /api/me`. */
export const patchMeRoute = defineRoute({
  id: "me.patch",
  method: "PATCH",
  path: "/api/me",
  summary:
    "Update the profile: name and title as signed on reports, portrait seed, handle, browser time zone. The organization is read-only: a body naming it is refused.",
  tags: ["me"],
  access: { kind: "session", capability: "settings.own" },
  rateLimit: { routeClass: "write", by: "user" },
  idempotent: true,
  body: z
    .object({
      displayName: z.string().trim().min(1).max(80).optional(),
      handle: z
        .string()
        .regex(/^[a-z0-9._-]{2,40}$/)
        .optional(),
      title: TITLE_SCHEMA.optional(),
      avatarSeed: z.string().min(1).max(64).optional(),
      timezone: ZONE_SCHEMA.optional(),
    })
    .strict(),
  responses: {
    200: { description: "The updated profile.", schema: PROFILE_SCHEMA },
    422: errorResponse("Body does not match the schema (VALIDATION_FAILED)."),
    ...SESSION_ERRORS,
  },
  handler: async ({ session, database, body, now }) => {
    if (Object.keys(body).length > 0)
      await database
        .update(users)
        .set({
          ...body,
          updatedAt: now,
        })
        .where(eq(users.id, session.userId));
    return { status: 200, body: await readProfile(database, session.userId) };
  },
});

/** Endpoint of `pages/api/me.ts`. */
export const meEndpoint = createEndpoint([getMeRoute, patchMeRoute]);
