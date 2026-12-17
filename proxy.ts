/**
 * Proxy (Next 16's request hook): a page request without a live session goes to the sign-in page
 * before any page renders, whatever the path (a known page, a case address or one that does not
 * exist), and the sign-in page brings the reader back to the address he asked for once he has signed
 * in (`modules/authReturnTo`).
 *
 * The session is checked against the database, not only the cookie's presence: a lapsed, revoked or
 * forged cookie is cleared and redirected the same way, so no page (404 included) is drawn for a
 * reader who is not signed in. The paths served without a session are listed once in
 * `modules/routes/config.yaml`.
 */
import { NextResponse, type NextRequest } from "next/server";
import { buildLoginPath } from "@/modules/authReturnTo";
import { isPublicPath } from "@/modules/routes";
import {
  clearedSessionCookie,
  readSession,
  readSessionToken,
} from "@/server/auth/session";
import { getDatabase } from "@/server/db";

/**
 * Redirects to the sign-in page when the request carries no live session.
 *
 * @param request - The request.
 * @returns A redirect carrying the original path and query (clearing a dead cookie), or `next()` to
 * continue.
 */
export async function proxy(request: NextRequest) {
  const { pathname, search } = request.nextUrl;
  if (isPublicPath(pathname)) return NextResponse.next();
  const token = readSessionToken(request.headers.get("cookie") ?? undefined);
  if (token && (await readSession(await getDatabase(), token, new Date())))
    return NextResponse.next();
  const response = NextResponse.redirect(
    new URL(buildLoginPath(`${pathname}${search}`), request.url),
  );
  if (token) response.headers.set("Set-Cookie", clearedSessionCookie());
  return response;
}
