/**
 * Sessions: opaque tokens stored hashed, carried by an httpOnly cookie.
 *
 * Sign-in creates a random 256-bit token; the browser gets it in a `Secure`, `HttpOnly`,
 * `SameSite=Strict` cookie and the `sessions` table keeps only its SHA-256, the role, the expiry
 * times, the user agent and a hashed IP. A session ends after `session.idleSeconds` without activity
 * or `session.absoluteSeconds` after sign-in, whichever comes first, or when revoked by sign-out.
 * Database sessions are used over JWTs because they can be revoked at once.
 */
import { createHash, randomBytes } from "node:crypto";
import { and, asc, desc, eq, isNull } from "drizzle-orm";
import {
  capabilitiesOf,
  SERVER_CONFIG,
  type Capability,
  type Role,
} from "@/server/config";
import type { Database } from "@/server/db";
import { sessions, users, userState } from "@/server/db/schema";
import { ensureDefaultOrganization } from "@/server/organizations/seed";

/** The `user_state` key the browser stores its preferences under. */
export const PREFERENCES_STATE_KEY = "settings.preferences";

/** An authenticated session, as the route layer hands it to handlers. */
export interface SessionContext {
  sessionId: string;
  userId: string;
  role: Role;
  capabilities: readonly Capability[];
}

/**
 * SHA-256 of a session token.
 *
 * @param token - The cookie value.
 * @returns Hex digest.
 */
export const hashSessionToken = (token: string): string =>
  createHash("sha256").update(token).digest("hex");

/**
 * @param database - Database.
 * @returns The id of the default user (`is_default`, the earliest when several), or `null` when none.
 */
const findDefaultUserId = async (
  database: Database,
): Promise<string | null> => {
  const [row] = await database
    .select({ id: users.id })
    .from(users)
    .where(eq(users.isDefault, true))
    .orderBy(asc(users.createdAt))
    .limit(1);
  return row?.id ?? null;
};

/**
 * Gives the default user the config's title while their profile has never had one (`null`); a title
 * the user set, or cleared (`""`), is kept.
 *
 * @param database - Database.
 * @param userId - The default user.
 */
const seedDefaultTitle = async (database: Database, userId: string) => {
  const { title } = SERVER_CONFIG.defaultUser;
  if (title)
    await database
      .update(users)
      .set({ title })
      .where(and(eq(users.id, userId), isNull(users.title)));
};

/**
 * Returns the user every sign-in opens as. While a default user exists that is them; otherwise the
 * config's user is created (or found by handle) and marked default. Either way a default user who
 * never had a title gets the config's one.
 *
 * @param database - Database.
 * @returns The default user's id.
 */
export const ensureDefaultUser = async (
  database: Database,
): Promise<string> => {
  const organizationId = await ensureDefaultOrganization(database);
  const existing = await findDefaultUserId(database);
  if (existing) {
    await seedDefaultTitle(database, existing);
    return existing;
  }
  const { displayName, handle, title, avatarSeed } = SERVER_CONFIG.defaultUser;
  await database
    .insert(users)
    .values({
      displayName,
      handle,
      title: title || null,
      organizationId,
      avatarSeed,
      isDefault: true,
    })
    .onConflictDoUpdate({ target: users.handle, set: { isDefault: true } });
  const [row] = await database
    .select({ id: users.id })
    .from(users)
    .where(eq(users.handle, handle));
  await seedDefaultTitle(database, row.id);
  return row.id;
};

/** What the sign-in card shows of the default user before sign-in; nothing else leaves. */
export interface DefaultPerson {
  /** The user's id, the first part of the identity their portrait redraws are kept under. */
  userId: string;
  displayName: string;
  /** The base seed of the portrait. */
  avatarSeed: string;
  /** Role of the user's latest session, `null` before the first sign-in. */
  lastRole: Role | null;
  /** The stored `settings.preferences` value (unvalidated), `null` when none is stored. */
  preferences: unknown;
}

/**
 * Reads the default user's public card data for the sign-in surfaces.
 *
 * @param database - Database.
 * @returns The person, or `null` while no user is marked default.
 */
export const readDefaultPerson = async (
  database: Database,
): Promise<DefaultPerson | null> => {
  const [user] = await database
    .select({
      userId: users.id,
      displayName: users.displayName,
      avatarSeed: users.avatarSeed,
    })
    .from(users)
    .where(eq(users.isDefault, true))
    .orderBy(asc(users.createdAt))
    .limit(1);
  if (!user) return null;
  const [session] = await database
    .select({ role: sessions.role })
    .from(sessions)
    .where(eq(sessions.userId, user.userId))
    .orderBy(desc(sessions.createdAt))
    .limit(1);
  const [stored] = await database
    .select({ value: userState.value })
    .from(userState)
    .where(
      and(
        eq(userState.userId, user.userId),
        eq(userState.key, PREFERENCES_STATE_KEY),
      ),
    );
  return {
    ...user,
    lastRole: session?.role ?? null,
    preferences: stored?.value ?? null,
  };
};

/**
 * Creates a session.
 *
 * @param database - Database.
 * @param input - User, role, request metadata and the current time.
 * @returns The token for the cookie and the absolute expiry.
 */
export const createSession = async (
  database: Database,
  input: {
    userId: string;
    role: Role;
    userAgent: string | null;
    ipHash: string | null;
    now: Date;
  },
): Promise<{ token: string; absoluteExpiresAt: Date }> => {
  const { idleSeconds, absoluteSeconds } = SERVER_CONFIG.session;
  const token = randomBytes(32).toString("base64url");
  const absoluteExpiresAt = new Date(
    input.now.getTime() + absoluteSeconds * 1000,
  );
  await database.insert(sessions).values({
    userId: input.userId,
    role: input.role,
    tokenHash: hashSessionToken(token),
    createdAt: input.now,
    lastSeenAt: input.now,
    idleExpiresAt: new Date(input.now.getTime() + idleSeconds * 1000),
    absoluteExpiresAt,
    userAgent: input.userAgent?.slice(0, 512) ?? null,
    ipHash: input.ipHash,
  });
  return { token, absoluteExpiresAt };
};

/**
 * Resolves a token to a live session and slides its idle expiry.
 *
 * @param database - Database.
 * @param token - Cookie value.
 * @param now - Current time.
 * @returns The session, or `null` when unknown, revoked, idle too long or past its absolute expiry.
 */
export const readSession = async (
  database: Database,
  token: string,
  now: Date,
): Promise<SessionContext | null> => {
  const [row] = await database
    .select()
    .from(sessions)
    .where(
      and(
        eq(sessions.tokenHash, hashSessionToken(token)),
        isNull(sessions.revokedAt),
      ),
    );
  if (!row || row.idleExpiresAt <= now || row.absoluteExpiresAt <= now)
    return null;
  const { idleSeconds, touchEverySeconds } = SERVER_CONFIG.session;
  if (now.getTime() - row.lastSeenAt.getTime() >= touchEverySeconds * 1000)
    await database
      .update(sessions)
      .set({
        lastSeenAt: now,
        idleExpiresAt: new Date(now.getTime() + idleSeconds * 1000),
      })
      .where(eq(sessions.id, row.id));
  return {
    sessionId: row.id,
    userId: row.userId,
    role: row.role,
    capabilities: capabilitiesOf(row.role),
  };
};

/**
 * Revokes a session.
 *
 * @param database - Database.
 * @param sessionId - Session to end.
 * @param now - Current time.
 */
export const revokeSession = async (
  database: Database,
  sessionId: string,
  now: Date,
): Promise<void> => {
  await database
    .update(sessions)
    .set({ revokedAt: now })
    .where(eq(sessions.id, sessionId));
};

/**
 * `Set-Cookie` value carrying a session token.
 *
 * @param token - Session token.
 * @param maxAgeSeconds - Cookie lifetime.
 * @returns The header value.
 */
export const sessionCookie = (token: string, maxAgeSeconds: number): string =>
  `${SERVER_CONFIG.session.cookieName}=${token}; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=${Math.max(0, Math.floor(maxAgeSeconds))}`;

/**
 * `Set-Cookie` value that deletes the session cookie (empty token, zero lifetime); sent on sign-out.
 *
 * @returns The header value.
 */
export const clearedSessionCookie = (): string => sessionCookie("", 0);

/**
 * Reads the session token from a `Cookie` header.
 *
 * @param cookieHeader - The header, possibly absent.
 * @returns The token, or `null`.
 */
export const readSessionToken = (
  cookieHeader: string | undefined,
): string | null => {
  if (!cookieHeader) return null;
  const prefix = `${SERVER_CONFIG.session.cookieName}=`;
  const part = cookieHeader
    .split(";")
    .map((piece) => piece.trim())
    .find((piece) => piece.startsWith(prefix));
  const token = part?.slice(prefix.length);
  return token && /^[A-Za-z0-9_-]{20,128}$/.test(token) ? token : null;
};
