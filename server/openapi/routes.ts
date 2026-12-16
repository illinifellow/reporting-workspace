/**
 * API documentation routes, behind the `api.docs` capability:
 * - `GET /api/openapi.json` — the OpenAPI document;
 * - `GET /api/docs` — Swagger UI page;
 * - `GET /api/docs/{asset}` — its script, stylesheet and start-up script, same origin (the CSP allows
 *   no third-party script).
 */
import { readFile } from "node:fs/promises";
import path from "node:path";
import { z } from "zod";
import { APP_CONFIG } from "@/config";
import { ERROR_CODES } from "@/modules/error/codes";
import { ApiError } from "@/server/http/errors";
import { createEndpoint, defineRoute } from "@/server/http/route";
import { errorResponse, SESSION_ERRORS } from "@/server/http/schemas";
import { buildOpenApiDocument } from "@/server/openapi/build";

/** Swagger UI files served, by asset name. */
const SWAGGER_ASSETS: Record<string, { file: string; contentType: string }> = {
  "swagger-ui.css": {
    file: "swagger-ui.css",
    contentType: "text/css; charset=utf-8",
  },
  "swagger-ui-bundle.js": {
    file: "swagger-ui-bundle.js",
    contentType: "text/javascript; charset=utf-8",
  },
};

/** Start-up script of the docs page (a file, since the CSP forbids inline scripts). */
const DOCS_INIT_SCRIPT = `window.addEventListener("load", function () {
  window.SwaggerUIBundle({ url: "/api/openapi.json", dom_id: "#docs", deepLinking: true, withCredentials: true });
});
`;

/** `GET /api/openapi.json`. */
export const openApiRoute = defineRoute({
  id: "docs.openapi",
  method: "GET",
  path: "/api/openapi.json",
  summary: "The OpenAPI document of this API.",
  tags: ["docs"],
  access: { kind: "session", capability: "api.docs" },
  rateLimit: { routeClass: "read", by: "user" },
  responses: {
    200: {
      description: "OpenAPI 3.1 document.",
      schema: z.record(z.string(), z.unknown()),
    },
    ...SESSION_ERRORS,
  },
  handler: async () => {
    // Loaded on call: the registry imports this module's endpoints.
    const { REGISTERED_ROUTES } = await import("@/server/registry");
    return { status: 200, body: buildOpenApiDocument(REGISTERED_ROUTES) };
  },
});

/** `GET /api/docs`. */
export const docsPageRoute = defineRoute({
  id: "docs.page",
  method: "GET",
  path: "/api/docs",
  summary: "Interactive API documentation (Swagger UI).",
  tags: ["docs"],
  access: { kind: "session", capability: "api.docs" },
  rateLimit: { routeClass: "read", by: "user" },
  responses: {
    200: { description: "HTML page.", contentType: "text/html" },
    ...SESSION_ERRORS,
  },
  handler: async () => ({
    status: 200,
    stream: `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><title>${APP_CONFIG.productName} API</title><link rel="stylesheet" href="/api/docs/swagger-ui.css"></head><body><div id="docs"></div><script src="/api/docs/swagger-ui-bundle.js"></script><script src="/api/docs/init.js"></script></body></html>`,
    headers: { "Content-Type": "text/html; charset=utf-8" },
  }),
});

/** `GET /api/docs/{asset}`. */
export const docsAssetRoute = defineRoute({
  id: "docs.asset",
  method: "GET",
  path: "/api/docs/{asset}",
  summary: "A file of the documentation page.",
  tags: ["docs"],
  access: { kind: "session", capability: "api.docs" },
  params: z
    .object({
      asset: z.enum(["swagger-ui.css", "swagger-ui-bundle.js", "init.js"]),
    })
    .strict(),
  responses: {
    200: { description: "The file.", contentType: "text/javascript" },
    404: errorResponse("Unknown asset (NOT_FOUND)."),
    ...SESSION_ERRORS,
  },
  handler: async ({ params }) => {
    if (params.asset === "init.js")
      return {
        status: 200,
        stream: DOCS_INIT_SCRIPT,
        headers: {
          "Content-Type": "text/javascript; charset=utf-8",
          "Cache-Control": "private, max-age=3600",
        },
      };
    const asset = SWAGGER_ASSETS[params.asset];
    if (!asset)
      throw new ApiError(404, ERROR_CODES.NOT_FOUND, "Unknown docs asset");
    const content = await readFile(
      path.join(process.cwd(), "node_modules/swagger-ui-dist", asset.file),
    );
    return {
      status: 200,
      stream: content,
      headers: {
        "Content-Type": asset.contentType,
        "Cache-Control": "private, max-age=3600",
      },
    };
  },
});

/** Endpoint of `pages/api/openapi.json.ts`. */
export const openApiEndpoint = createEndpoint([openApiRoute]);

/** Endpoint of `pages/api/docs/index.ts`. */
export const docsPageEndpoint = createEndpoint([docsPageRoute]);

/** Endpoint of `pages/api/docs/[asset].ts`. */
export const docsAssetEndpoint = createEndpoint([docsAssetRoute]);
