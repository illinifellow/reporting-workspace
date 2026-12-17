/**
 * API entry point; the route lives in `server/organizations/routes`.
 */
import { organizationLogoEndpoint } from "@/server/organizations/routes";

/**
 * Next.js route settings, written as a literal because Next reads them without running the file:
 * the body parser is off (the route layer reads bodies itself) and the route answers on its own.
 */
export const config = { api: { bodyParser: false, externalResolver: true } };

export default organizationLogoEndpoint;
