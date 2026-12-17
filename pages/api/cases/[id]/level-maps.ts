/**
 * API entry point; the route, schemas and rules live in `server/levelmaps/routes`.
 */
import { levelMapsEndpoint } from "@/server/levelmaps/routes";

/**
 * Next.js route settings, written as a literal because Next reads them without running the file:
 * the body parser is off (the route layer reads bodies itself) and the route answers on its own.
 */
export const config = { api: { bodyParser: false, externalResolver: true } };

export default levelMapsEndpoint;
