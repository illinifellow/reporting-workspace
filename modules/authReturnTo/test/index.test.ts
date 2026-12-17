/**
 * @file Return after sign-in: a reader sent to sign in from `/cases/<id>` comes back to that case with
 * its query, and the parameter can never lead off the site.
 */
import { buildLoginPath, readReturnToPath } from "@/modules/authReturnTo";
import { isPublicPath } from "@/modules/routes";

describe("authReturnTo", () => {
  /** The case and its query survive the round trip through the sign-in page. */
  it("returns to the case with its query", () => {
    const login = buildLoginPath("/cases/42?view=prior");
    expect(login).toBe("/login?next=%2Fcases%2F42%3Fview%3Dprior");
    expect(readReturnToPath(login.split("?")[1])).toBe("/cases/42?view=prior");
  });

  /** The home page needs no parameter. */
  it("sends the home page to the plain sign-in", () => {
    expect(buildLoginPath("/")).toBe("/login");
  });

  /** An open redirect would let a crafted link send the reader elsewhere after his password. */
  it("refuses addresses that leave the site", () => {
    ["https://x.io", "//x.io", "/\\x.io", "/login?next=/"].forEach((next) =>
      expect(readReturnToPath(`?next=${encodeURIComponent(next)}`)).toBe("/"),
    );
  });
});

describe("routes", () => {
  /** The sign-in page and the API must stay reachable without a session; the workspace must not. */
  it("tells public paths from session-only ones", () => {
    expect(isPublicPath("/login")).toBe(true);
    expect(isPublicPath("/api/cases")).toBe(true);
    expect(isPublicPath("/")).toBe(false);
    expect(isPublicPath("/cases/42")).toBe(false);
    expect(isPublicPath("/loginx")).toBe(false);
  });
});
