/**
 * @file authReturnTo — brings a reader back to the address he asked for once he has signed in.
 *
 * The proxy sends a page request without a session to the sign-in page with the original path and
 * query in its `next` parameter ({@link buildLoginPath}); the sign-in page reads it back
 * ({@link readReturnToPath}) and opens it after a successful sign-in. Only an app-local path is ever
 * accepted, so the parameter cannot send the reader to another site.
 */
import { HOME_PATH, LOGIN_PATH } from "@/modules/routes";

/** Query parameter of the sign-in page that carries the address to return to. */
export const RETURN_TO_PARAMETER = "next";

/**
 * Whether a value is safe to navigate to after sign-in.
 *
 * @param value - Candidate of unknown type.
 * @returns `true` for a string starting with `/` but not `//` or `/\` (both reach another host) and
 *   not the sign-in page itself.
 */
export const isValidReturnToPath = (value: unknown): value is string =>
  typeof value === "string" &&
  value.startsWith("/") &&
  !value.startsWith("//") &&
  !value.startsWith("/\\") &&
  value.split(/[?#]/)[0] !== LOGIN_PATH;

/**
 * The sign-in address that returns to a path.
 *
 * @param returnTo - The path with its query (`/cases/<id>?view=…`).
 * @returns The sign-in path, with `next` unless `returnTo` is the home page or not app-local.
 */
export const buildLoginPath = (returnTo: string): string =>
  isValidReturnToPath(returnTo) && returnTo !== HOME_PATH
    ? `${LOGIN_PATH}?${new URLSearchParams({ [RETURN_TO_PARAMETER]: returnTo })}`
    : LOGIN_PATH;

/**
 * Reads where the sign-in should lead.
 *
 * @param search - The sign-in page's query string (`location.search`), with or without `?`.
 * @returns The validated `next` path, or the home page when it is absent or unsafe.
 */
export const readReturnToPath = (search: string): string => {
  const value = new URLSearchParams(search).get(RETURN_TO_PARAMETER);
  return isValidReturnToPath(value) ? value : HOME_PATH;
};
