/**
 * API entry point; the routes, schemas and rules live in `server/dicomweb/routes`.
 */
import { dicomwebEndpoint } from "@/server/dicomweb/routes";

// Literal on purpose: Next reads page config statically. The route layer reads bodies itself.
export const config = { api: { bodyParser: false, externalResolver: true } };

export default dicomwebEndpoint;
