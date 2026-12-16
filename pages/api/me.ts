/**
 * API entry point; the routes, schemas and rules live in `server/me/routes`.
 */
import { meEndpoint } from "@/server/me/routes";

// Literal on purpose: Next reads page config statically. The route layer reads bodies itself.
export const config = { api: { bodyParser: false, externalResolver: true } };

export default meEndpoint;
