/**
 * API entry point; the routes, schemas and rules live in `server/state/routes`.
 */
import { stateBatchEndpoint } from "@/server/state/routes";

// Literal on purpose: Next reads page config statically. The route layer reads bodies itself.
export const config = { api: { bodyParser: false, externalResolver: true } };

export default stateBatchEndpoint;
