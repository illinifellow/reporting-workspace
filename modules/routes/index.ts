/**
 * @file The application's route declarations: the workspace home, the sign-in page, the address of
 * an open case (and its older form, which `next.config.js` redirects) and the public paths served
 * without a session. The proxy (`proxy.ts`) and the pages read them from
 * `modules/routes/config.yaml`, so a page added to one list is never missing from the other.
 *
 * Depends on nothing but its config: the proxy runs before any page and must not pull the store or
 * React in for a list of strings.
 */
import { z } from "zod";
import { parseConfig } from "@/config";
import rawRoutesConfig from "@/modules/routes/config.yaml";

/** The validated configuration. */
export const ROUTES_CONFIG = parseConfig(
  z
    .object({
      home: z.string().startsWith("/"),
      login: z.string().startsWith("/"),
      case: z.string().startsWith("/"),
      legacyCase: z.string().startsWith("/"),
      public: z.array(z.string().startsWith("/")).min(1),
    })
    .strict(),
  rawRoutesConfig,
  "modules/routes/config.yaml",
);

/** The workspace page. */
export const HOME_PATH = ROUTES_CONFIG.home;

/** The sign-in page. */
export const LOGIN_PATH = ROUTES_CONFIG.login;

/** The address prefix of an open case: `<CASE_PATH>/<id>`. */
export const CASE_PATH = ROUTES_CONFIG.case;

/**
 * Whether a path is served without a session.
 *
 * @param pathname - The request's path, no query.
 * @returns `true` when a configured entry covers it: a prefix ending in `/` covers everything under
 *   it, any other entry only that exact path.
 */
export const isPublicPath = (pathname: string): boolean =>
  ROUTES_CONFIG.public.some((entry) =>
    entry.endsWith("/") ? pathname.startsWith(entry) : pathname === entry,
  );
