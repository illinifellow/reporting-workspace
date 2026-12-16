/**
 * OpenAPI 3.1 document built from the route registry: the same definitions that validate requests.
 *
 * Each route contributes its method, path (Next's `{param*}` catch-all becomes `{param}`), summary,
 * tags, params and query as parameters, the body as `requestBody`, every documented response, and the
 * cookie security requirement unless it is public. Schemas come from zod's own JSON Schema output.
 */
import { z } from "zod";
import { APP_CONFIG } from "@/config";
import { SERVER_CONFIG } from "@/server/config";
import type { AnyRouteDefinition } from "@/server/http/route";

/** JSON Schema of a zod schema, in the given direction. */
const toSchema = (schema: z.ZodType, io: "input" | "output") =>
  z.toJSONSchema(schema, { io, unrepresentable: "any", target: "openapi-3.0" });

/**
 * Parameters of a route from its params and query schemas.
 *
 * @param route - The route.
 * @returns OpenAPI parameter objects.
 */
const buildParameters = (route: AnyRouteDefinition) => {
  const fromObject = (
    schema: z.ZodType | undefined,
    location: "path" | "query",
  ) => {
    if (!schema) return [];
    const json = toSchema(schema, "input") as {
      properties?: Record<string, unknown>;
      required?: string[];
    };
    return Object.entries(json.properties ?? {}).map(([name, property]) => ({
      name,
      in: location,
      required: location === "path" || (json.required ?? []).includes(name),
      schema: property,
    }));
  };
  return [
    ...fromObject(route.params, "path"),
    ...fromObject(route.query, "query"),
  ];
};

/**
 * Builds the OpenAPI document.
 *
 * @param routes - Every registered route.
 * @returns The document as a plain object.
 */
export const buildOpenApiDocument = (routes: readonly AnyRouteDefinition[]) => {
  const paths: Record<string, Record<string, unknown>> = {};
  for (const route of routes) {
    const path = route.path.replace(/\{(\w+)\*\}/g, "{$1}");
    paths[path] ??= {};
    paths[path][route.method.toLowerCase()] = {
      operationId: route.id,
      summary: route.summary,
      tags: route.tags,
      ...(route.access.kind === "public" ? { security: [] } : {}),
      ...(route.access.kind === "session" && route.access.capability
        ? { "x-capability": route.access.capability }
        : {}),
      ...(route.rateLimit
        ? { "x-rate-limit-class": route.rateLimit.routeClass }
        : {}),
      parameters: [
        ...buildParameters(route),
        ...(route.idempotent
          ? [
              {
                name: "Idempotency-Key",
                in: "header",
                required: false,
                schema: { type: "string" },
              },
            ]
          : []),
        ...(route.access.kind === "session" &&
        route.method !== "GET" &&
        !route.epochExempt
          ? [
              {
                name: "X-Dataset-Epoch",
                in: "header",
                required: false,
                description:
                  "Dataset epoch the client loaded; a stale one answers 409 DATASET_EPOCH_STALE.",
                schema: { type: "integer", minimum: 1 },
              },
            ]
          : []),
      ],
      ...(route.body
        ? {
            requestBody: {
              required: true,
              content: {
                "application/json": { schema: toSchema(route.body, "input") },
              },
            },
          }
        : {}),
      responses: Object.fromEntries(
        Object.entries(route.responses).map(([status, response]) => [
          status,
          {
            description: response.description,
            ...(response.schema
              ? {
                  content: {
                    "application/json": {
                      schema: toSchema(response.schema, "output"),
                    },
                  },
                }
              : response.contentType
                ? { content: { [response.contentType]: {} } }
                : {}),
          },
        ]),
      ),
    };
  }
  return {
    openapi: "3.1.0",
    info: {
      title: `${APP_CONFIG.productName} API`,
      version: "1",
      description:
        "Every error answers { error: { code, debug, requestId, issues? } } with a semantic status. Mutations need a same-origin Origin header and accept Idempotency-Key where documented.",
    },
    components: {
      securitySchemes: {
        session: {
          type: "apiKey",
          in: "cookie",
          name: SERVER_CONFIG.session.cookieName,
        },
      },
    },
    security: [{ session: [] }],
    paths,
  };
};
