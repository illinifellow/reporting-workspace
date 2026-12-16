/**
 * Sign-in and sign-out routes: `POST /api/session`, `DELETE /api/session`.
 *
 * Sign-in is the only public mutation. It is rate-limited per IP, paused with a growing wait after
 * repeated failures, and answers the role the password opened with its capabilities.
 */
import { z } from "zod";
import { ERROR_CODES } from "@/modules/error/codes";
import {
  capabilitiesOf,
  CAPABILITIES,
  ROLES,
  SERVER_CONFIG,
} from "@/server/config";
import { resolvePasswordRole } from "@/server/auth/password";
import {
  clearedSessionCookie,
  createSession,
  ensureDefaultUser,
  revokeSession,
  sessionCookie,
} from "@/server/auth/session";
import { ApiError } from "@/server/http/errors";
import {
  assertSignInAllowed,
  clearSignInFailures,
  recordSignInFailure,
} from "@/server/http/rateLimit";
import { createEndpoint, defineRoute } from "@/server/http/route";
import { errorResponse, SESSION_ERRORS } from "@/server/http/schemas";

/** Answer of a successful sign-in. */
const SIGN_IN_RESPONSE_SCHEMA = z
  .object({ role: z.enum(ROLES), capabilities: z.array(z.enum(CAPABILITIES)) })
  .strict();

/** `POST /api/session`: password → session cookie. */
export const signInRoute = defineRoute({
  id: "session.create",
  method: "POST",
  path: "/api/session",
  summary: "Sign in with a password; the password decides the role.",
  tags: ["session"],
  access: { kind: "public" },
  rateLimit: { routeClass: "signIn", by: "ip" },
  bodyLimitBytes: 1024,
  body: z.object({ password: z.string().min(1).max(256) }).strict(),
  responses: {
    201: {
      description: "Signed in; the session cookie is set.",
      schema: SIGN_IN_RESPONSE_SCHEMA,
    },
    401: errorResponse("The password matches no role (INVALID_PASSWORD)."),
    403: errorResponse("Foreign Origin (ORIGIN_MISMATCH)."),
    422: errorResponse("Body does not match the schema (VALIDATION_FAILED)."),
    429: errorResponse(
      "Too many attempts or a backoff wait (RATE_LIMITED); see Retry-After.",
    ),
    503: errorResponse(
      "No password configured (AUTH_NOT_CONFIGURED) or database unreachable.",
    ),
  },
  handler: async ({ body, database, request, now, ipKey, log }) => {
    await assertSignInAllowed(database, ipKey, now);
    const role = await resolvePasswordRole(body.password);
    if (!role) {
      const waitSeconds = await recordSignInFailure(database, ipKey, now);
      log.warn("sign-in refused", { waitSeconds });
      throw new ApiError(
        401,
        ERROR_CODES.INVALID_PASSWORD,
        "Password matches no role",
        {
          headers:
            waitSeconds > 0 ? { "Retry-After": String(waitSeconds) } : {},
        },
      );
    }
    await clearSignInFailures(database, ipKey);
    const userId = await ensureDefaultUser(database);
    const { token } = await createSession(database, {
      userId,
      role,
      userAgent: request.headers["user-agent"] ?? null,
      ipHash: ipKey,
      now,
    });
    log.info("signed in", { role });
    return {
      status: 201,
      body: { role, capabilities: [...capabilitiesOf(role)] },
      headers: {
        "Set-Cookie": sessionCookie(
          token,
          SERVER_CONFIG.session.absoluteSeconds,
        ),
      },
    };
  },
});

/** `DELETE /api/session`: revoke the session and clear the cookie. */
export const signOutRoute = defineRoute({
  id: "session.delete",
  method: "DELETE",
  path: "/api/session",
  summary: "Sign out: the session is revoked at once.",
  tags: ["session"],
  access: { kind: "session", capability: null },
  responses: {
    204: { description: "Signed out; the cookie is cleared." },
    ...SESSION_ERRORS,
  },
  handler: async ({ session, database, now }) => {
    await revokeSession(database, session.sessionId, now);
    return { status: 204, headers: { "Set-Cookie": clearedSessionCookie() } };
  },
});

/** Endpoint of `pages/api/session.ts`. */
export const sessionEndpoint = createEndpoint([signInRoute, signOutRoute]);
