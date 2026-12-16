/**
 * API entry point; the routes, schemas and rules live in `server/stats/routes`.
 */
import { statsEndpoints } from "@/server/stats/routes";

// Literal on purpose: Next reads page config statically. The route layer reads bodies itself.
export const config = { api: { bodyParser: false, externalResolver: true } };

export default statsEndpoints.secondlooks;
