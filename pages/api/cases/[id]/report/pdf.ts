/**
 * API entry point; the routes, schemas and rules live in `server/pdf/routes`.
 */
import { pdfEndpoint } from "@/server/pdf/routes";

// Literal on purpose: Next reads page config statically. The route layer reads bodies itself.
export const config = { api: { bodyParser: false, externalResolver: true } };

export default pdfEndpoint;
