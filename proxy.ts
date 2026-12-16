/**
 * Proxy (Next 16's request hook): pages without a session cookie go to `/login`.
 *
 * It only checks that the cookie is present; the session itself is verified by every API route
 * against the database, so a forged cookie opens an empty page shell and nothing else. Public: the
 * sign-in page, the API (which answers 401 itself), DICOMweb (same), fonts and Next.s own assets.
 */
import { NextResponse, type NextRequest } from "next/server";
import { SERVER_CONFIG } from "@/server/config";

/**
 * Redirects to `/login` when the session cookie is missing.
 *
 * @param request - The page request.
 * @returns A redirect, or `next()` to continue.
 */
export function proxy(request: NextRequest) {
  if (request.cookies.has(SERVER_CONFIG.session.cookieName))
    return NextResponse.next();
  const url = request.nextUrl.clone();
  url.pathname = "/login";
  url.search = "";
  return NextResponse.redirect(url);
}

export const config = {
  matcher: [
    "/((?!login|api/|dicom-web/|fonts/|_next/|favicon\\.ico|sw\\.js).*)",
  ],
};
