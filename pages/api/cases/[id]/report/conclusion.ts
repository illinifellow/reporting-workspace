/**
 * API entry point; the routes, schemas and rules live in `server/assist/routes`.
 */
import { conclusionEndpoint } from "@/server/assist/routes";

// Literal on purpose: Next reads page config statically. The route layer reads bodies itself.
export const config = { api: { bodyParser: false, externalResolver: true } };

export default conclusionEndpoint;
