/**
 * API entry point; the routes, schemas and rules live in `server/keyimages/routes`.
 */
import { keyImageEndpoint } from "@/server/keyimages/routes";

// Literal on purpose: Next reads page config statically. The route layer reads bodies itself.
export const config = { api: { bodyParser: false, externalResolver: true } };

export default keyImageEndpoint;
