/**
 * `GET /api/cases/{id}/report/pdf`: the PDF of a report version; a signed one prints where its
 * signature is verified, on the origin the request came to.
 */
import type { IncomingMessage } from "node:http";
import { z } from "zod";
import { createEndpoint, defineRoute } from "@/server/http/route";
import {
  errorResponse,
  SESSION_ERRORS,
  CASE_ID_SCHEMA,
} from "@/server/http/schemas";
import { renderReportPdf } from "@/server/pdf/service";

/**
 * The origin a request reached the server on, for addresses printed in the PDF.
 *
 * @param request - Incoming request.
 * @returns `<proto>://<host>`: the proxy's `x-forwarded-proto` (first value) or `https`, and the
 *   `x-forwarded-host` or `host` header.
 */
const requestOrigin = (request: IncomingMessage): string => {
  const first = (value: string | string[] | undefined) =>
    (Array.isArray(value) ? value[0] : value)?.split(",")[0].trim();
  const protocol = first(request.headers["x-forwarded-proto"]) || "https";
  const host =
    first(request.headers["x-forwarded-host"]) || request.headers.host;
  return `${protocol}://${host}`;
};

/** `GET /api/cases/{id}/report/pdf`. */
export const pdfRoute = defineRoute({
  id: "report.pdf",
  method: "GET",
  path: "/api/cases/{id}/report/pdf",
  summary:
    "PDF of a report version (`seq`, the latest when omitted): draft with a watermark, on hold, or signed with the signature block.",
  tags: ["report"],
  access: { kind: "session", capability: "cases.read" },
  rateLimit: { routeClass: "read", by: "user" },
  params: z.object({ id: CASE_ID_SCHEMA }).strict(),
  query: z
    .object({
      seq: z.coerce.number().int().min(1).max(2_147_483_647).optional(),
    })
    .strict(),
  responses: {
    200: { description: "The PDF.", contentType: "application/pdf" },
    404: errorResponse("Unknown case or version (NOT_FOUND)."),
    409: errorResponse("The case has no report (INVALID_CASE_STATUS)."),
    422: errorResponse(
      "Params or query do not match the schema (VALIDATION_FAILED).",
    ),
    ...SESSION_ERRORS,
    403: errorResponse(
      "Another user's case (CASE_FORBIDDEN) or the role lacks the capability (FORBIDDEN_ROLE).",
    ),
  },
  handler: async ({ params, query, session, database, now, request }) => {
    const { bytes, fileName } = await renderReportPdf(
      database,
      {
        caseId: params.id,
        userId: session.userId,
        seq: query.seq,
        origin: requestOrigin(request),
      },
      now,
    );
    return {
      status: 200,
      stream: bytes,
      headers: {
        "Content-Type": "application/pdf",
        "Content-Length": String(bytes.length),
        "Content-Disposition": `attachment; filename="${fileName}"`,
      },
    };
  },
});

/** Endpoint of `pages/api/cases/[id]/report/pdf.ts`. */
export const pdfEndpoint = createEndpoint([pdfRoute]);
