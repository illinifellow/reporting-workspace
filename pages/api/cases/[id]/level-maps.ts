/**
 * API entry point; the route, schemas and rules live in `server/levelmaps/routes`.
 */
import { levelMapsEndpoint } from "@/server/levelmaps/routes";

// Literal on purpose: Next reads page config statically. The route layer reads bodies itself.
export const config = { api: { bodyParser: false, externalResolver: true } };

export default levelMapsEndpoint;
