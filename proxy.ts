/**
 * Proxy (Next 16's request hook): a page request without a session cookie goes to the sign-in page,
 * which brings the reader back to the address he asked for once he has signed in
 * (`modules/authReturnTo`).
 *
 * It only checks that the cookie is present; the session itself is verified by every API route
 * against the database, so a forged cookie opens an empty page shell and nothing else. The paths
 * served without a session are listed once in `modules/routes/config.yaml`.
 */
import { NextResponse, type NextRequest } from "next/server";
import { buildLoginPath } from "@/modules/authReturnTo";
import { isPublicPath } from "@/modules/routes";
import { SERVER_CONFIG } from "@/server/config";

/**
 * Redirects to the sign-in page when the session cookie is missing.
 *
 * @param request - The request.
 * @returns A redirect carrying the original path and query, or `next()` to continue.
 */
export function proxy(request: NextRequest) {
  const { pathname, search } = request.nextUrl;
  if (
    isPublicPath(pathname) ||
    request.cookies.has(SERVER_CONFIG.session.cookieName)
  )
    return NextResponse.next();
  return NextResponse.redirect(
    new URL(buildLoginPath(`${pathname}${search}`), request.url),
  );
}
