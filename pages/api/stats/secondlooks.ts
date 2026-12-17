/**
 * API entry point; the routes, schemas and rules live in `server/stats/routes`.
 */
import { statsEndpoints } from "@/server/stats/routes";

/**
 * Next.js route settings, written as a literal because Next reads them without running the file:
 * the body parser is off (the route layer reads bodies itself) and the route answers on its own.
 */
export const config = { api: { bodyParser: false, externalResolver: true } };

/** The route handler. */
export default statsEndpoints.secondlooks;
