/**
 * The route layer: one definition per endpoint drives validation, access, limits and OpenAPI.
 *
 * A route definition names its method and path template, who may call it (public, or a session
 * holding a capability), its rate-limit class, its zod `.strict()` schemas for params, query, body and
 * every response, and its handler. `createEndpoint` turns the definitions sharing one path into the
 * Next API handler of one `pages/api` file, and `server/openapi` turns the same objects into the
 * OpenAPI document. Per request, in order:
 *
 * 1. request id, security headers, `Cache-Control: no-store`;
 * 2. method dispatch (405 with `Allow`);
 * 3. session from the cookie (401) and the route's capability (403 FORBIDDEN_ROLE);
 * 4. `Origin` check on every mutation (403 ORIGIN_MISMATCH); `X-Dataset-Epoch` of a session mutation,
 *    when sent, must name the current dataset (409 DATASET_EPOCH_STALE) unless the route is exempt;
 * 5. rate limit (429 with `Retry-After`);
 * 6. params and query through their schemas (422);
 * 7. body: `Content-Type` (415), byte cap (413), JSON depth/value guard (422), JSON parse (400),
 *    schema (422);
 * 8. `Idempotency-Key` replay;
 * 9. the handler; then one JSON log line (`requestId`, `route`, `status`, `durationMs`).
 *
 * Failures become `{ error: { code, debug, requestId, issues? } }`: `ApiError` with its status, an
 * unreachable database 503, anything else 500 logged at `error` level.
 */
import { randomBytes } from "node:crypto";
import type { IncomingMessage, ServerResponse } from "node:http";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import type { NextApiRequest, NextApiResponse } from "next";
import { z } from "zod";
import {
  ERROR_CODES,
  type ErrorBody,
  type ErrorIssue,
} from "@/modules/error/codes";
import { logger, type Logger } from "@/modules/logger";
import {
  readSession,
  readSessionToken,
  type SessionContext,
} from "@/server/auth/session";
import {
  SERVER_CONFIG,
  type Capability,
  type RateLimitClass,
} from "@/server/config";
import { getDatabase, isDatabaseUnavailable, type Database } from "@/server/db";
import { parseJsonBody, readRawBody } from "@/server/http/body";
import { ApiError } from "@/server/http/errors";
import {
  findStoredResponse,
  hashRequest,
  readIdempotencyKey,
  storeResponse,
} from "@/server/http/idempotency";
import { consumeRateLimit, hashKey } from "@/server/http/rateLimit";
import { buildSecurityHeaders } from "@/server/http/securityHeaders";
import { assertEpoch, EPOCH_HEADER, readEpochHeader } from "@/server/epoch";

/** HTTP methods the API uses. */
export type HttpMethod = "GET" | "POST" | "PUT" | "PATCH" | "DELETE";

/** Who may call a route. */
export type RouteAccess =
  { kind: "public" } | { kind: "session"; capability: Capability | null };

/** Rate-limit settings of a route: the class and what one counter is keyed by. */
export interface RouteRateLimit {
  routeClass: RateLimitClass;
  /** `ip` (public routes), `user`, or `userAndParam` (user plus one path param, e.g. the case id). */
  by: "ip" | "user" | "userAndParam";
  /** Path param joined to the user for `userAndParam`. */
  param?: string;
}

/** One documented response of a route. */
export interface RouteResponse {
  description: string;
  /** Schema of a JSON body; omitted for empty or binary bodies. */
  schema?: z.ZodType;
  /** Media type of a non-JSON body (`application/dicom+json`, `image/webp`). */
  contentType?: string;
}

/** A JSON (or empty) handler result. */
export interface JsonResult {
  status: number;
  body?: unknown;
  headers?: Record<string, string | string[]>;
}

/** A streamed handler result (files from storage, HTML, assets). */
export interface StreamResult {
  status: number;
  stream: Readable | ReadableStream<Uint8Array> | Buffer | string;
  headers: Record<string, string>;
}

/** What a handler returns. */
export type RouteResult = JsonResult | StreamResult;

/** What a handler receives. */
export interface RouteContext<TParams, TQuery, TBody, TSession> {
  params: TParams;
  query: TQuery;
  body: TBody;
  /** The session; present on every session route. */
  session: TSession;
  database: Database;
  request: IncomingMessage;
  requestId: string;
  log: Logger;
  /** Time the request started; services use it as "now". */
  now: Date;
  /** Hashed client IP. */
  ipKey: string;
}

/** Zod schema or nothing. */
type MaybeSchema = z.ZodType | undefined;

/** Output type of a maybe-schema (`undefined` when absent). */
type Infer<TSchema extends MaybeSchema> = TSchema extends z.ZodType
  ? z.infer<TSchema>
  : undefined;

/** A route definition. */
export interface RouteDefinition<
  TParams extends MaybeSchema = MaybeSchema,
  TQuery extends MaybeSchema = MaybeSchema,
  TBody extends MaybeSchema = MaybeSchema,
  TAccess extends RouteAccess = RouteAccess,
> {
  /** Stable id, `area.action` (OpenAPI operationId). */
  id: string;
  method: HttpMethod;
  /** Path template with `{param}` marks, `{param*}` for a catch-all. */
  path: string;
  summary: string;
  tags: string[];
  access: TAccess;
  rateLimit?: RouteRateLimit;
  /** Byte cap of the body; defaults to `http.bodyLimitBytes`. */
  bodyLimitBytes?: number;
  /** Accepts `Idempotency-Key` (mutations replayed from the offline journal). */
  idempotent?: boolean;
  /** Skips the `X-Dataset-Epoch` check (the demo reset itself, which moves the epoch). */
  epochExempt?: boolean;
  params?: TParams;
  query?: TQuery;
  body?: TBody;
  responses: Record<number, RouteResponse>;
  handler: (
    context: RouteContext<
      Infer<TParams>,
      Infer<TQuery>,
      Infer<TBody>,
      TAccess extends { kind: "session" } ? SessionContext : null
    >,
  ) => Promise<RouteResult>;
}

/** Any route definition, as stored in endpoint and registry lists. */
export type AnyRouteDefinition = RouteDefinition<any, any, any, any>;

/**
 * Declares a route with its types inferred from the schemas.
 *
 * @param definition - The route.
 * @returns The same object.
 */
export const defineRoute = <
  TParams extends MaybeSchema = undefined,
  TQuery extends MaybeSchema = undefined,
  TBody extends MaybeSchema = undefined,
  TAccess extends RouteAccess = RouteAccess,
>(
  definition: RouteDefinition<TParams, TQuery, TBody, TAccess>,
): RouteDefinition<TParams, TQuery, TBody, TAccess> => definition;

/** A Next API handler carrying its route definitions. */
export interface Endpoint {
  (request: NextApiRequest, response: NextApiResponse): Promise<void>;
  /** The routes served by this file. */
  routes: readonly AnyRouteDefinition[];
}

/** Security headers of API responses (no `eval` needed by JSON). */
const API_SECURITY_HEADERS = buildSecurityHeaders();

/** Methods that change state and therefore need a same-origin `Origin`. */
const MUTATING_METHODS = new Set(["POST", "PUT", "PATCH", "DELETE"]);

/**
 * Makes a request id.
 *
 * @returns `req_` plus 16 random base32-like characters.
 */
const createRequestId = (): string =>
  `req_${randomBytes(10).toString("base64url")}`;

/**
 * Client IP: the first `X-Forwarded-For` hop (set by the platform), else the socket address.
 *
 * @param request - Incoming request.
 * @returns The IP text, or `unknown`.
 */
const readClientIp = (request: IncomingMessage): string => {
  const forwarded = request.headers["x-forwarded-for"];
  const first = (Array.isArray(forwarded) ? forwarded[0] : forwarded)
    ?.split(",")[0]
    ?.trim();
  return first || request.socket?.remoteAddress || "unknown";
};

/**
 * Converts zod issues to the contract's `issues`: path and rule, never the value.
 *
 * @param scope - `params`, `query` or `body`.
 * @param error - The zod error.
 * @returns Issues.
 */
export const toIssues = (scope: string, error: z.ZodError): ErrorIssue[] =>
  error.issues.map((issue) => ({
    path: [scope, ...issue.path.map(String)].join("."),
    code: issue.code,
  }));

/**
 * Parses a value with a schema or throws 422.
 *
 * @param scope - `params`, `query` or `body`.
 * @param schema - Schema, or undefined to pass nothing on.
 * @param value - Raw value.
 * @returns The parsed value.
 * @throws ApiError 422 VALIDATION_FAILED with issues.
 */
const parseWith = (
  scope: string,
  schema: z.ZodType | undefined,
  value: unknown,
): unknown => {
  if (!schema) return undefined;
  const result = schema.safeParse(value);
  if (result.success) return result.data;
  throw new ApiError(
    422,
    ERROR_CODES.VALIDATION_FAILED,
    `${scope} does not match the schema`,
    {
      issues: toIssues(scope, result.error),
    },
  );
};

/**
 * Names of the params in a path template.
 *
 * @param path - Template such as `/api/cases/{id}/report/versions/{seq}`.
 * @returns `["id", "seq"]`.
 */
export const pathParamNames = (path: string): string[] =>
  [...path.matchAll(/\{(\w+)\*?\}/g)].map((match) => match[1]);

/**
 * Splits Next's merged `req.query` into path params and query-string values.
 *
 * @param route - The route (its template names the params).
 * @param merged - `req.query`.
 * @returns `{ params, query }`.
 */
const splitQuery = (
  route: AnyRouteDefinition,
  merged: NextApiRequest["query"],
): { params: Record<string, unknown>; query: Record<string, unknown> } => {
  const names = new Set(pathParamNames(route.path));
  const params: Record<string, unknown> = {};
  const query: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(merged ?? {}))
    (names.has(key) ? params : query)[key] = value;
  return { params, query };
};

/**
 * Writes a JSON response.
 *
 * @param response - Server response.
 * @param status - Status.
 * @param body - Body, or undefined for none.
 * @param headers - Extra headers.
 */
const sendJson = (
  response: ServerResponse,
  status: number,
  body: unknown,
  headers: Record<string, string | string[]> = {},
): void => {
  response.statusCode = status;
  for (const [name, value] of Object.entries(headers))
    response.setHeader(name, value);
  if (body === undefined || status === 204) {
    response.end();
    return;
  }
  response.setHeader("Content-Type", "application/json; charset=utf-8");
  response.end(JSON.stringify(body));
};

/**
 * Writes a streamed response.
 *
 * @param response - Server response.
 * @param result - Stream result.
 */
const sendStream = async (
  response: ServerResponse,
  result: StreamResult,
): Promise<void> => {
  response.statusCode = result.status;
  for (const [name, value] of Object.entries(result.headers))
    response.setHeader(name, value);
  const { stream } = result;
  if (typeof stream === "string" || Buffer.isBuffer(stream)) {
    response.end(stream);
    return;
  }
  const readable =
    stream instanceof Readable
      ? stream
      : Readable.fromWeb(
          stream as import("node:stream/web").ReadableStream<Uint8Array>,
        );
  await pipeline(readable, response);
};

/**
 * Builds the error body of the contract.
 *
 * @param error - The API error.
 * @param requestId - Request id.
 * @returns The body.
 */
const errorBody = (error: ApiError, requestId: string): ErrorBody => ({
  error: {
    ...(error.options.extra ?? {}),
    code: error.code,
    debug: error.debug,
    requestId,
    ...(error.options.issues ? { issues: error.options.issues } : {}),
  },
});

/**
 * Checks that a mutation comes from this origin.
 *
 * @param request - Incoming request.
 * @throws ApiError 403 ORIGIN_MISMATCH when `Origin` is missing or names another host.
 */
const assertSameOrigin = (request: IncomingMessage): void => {
  const origin = request.headers.origin;
  const forwardedHost = request.headers["x-forwarded-host"];
  const host =
    (Array.isArray(forwardedHost) ? forwardedHost[0] : forwardedHost) ??
    request.headers.host;
  let originHost: string | null = null;
  try {
    originHost = origin ? new URL(origin).host : null;
  } catch {
    originHost = null;
  }
  if (!originHost || originHost !== host)
    throw new ApiError(
      403,
      ERROR_CODES.ORIGIN_MISMATCH,
      "Origin does not match this site",
    );
};

/**
 * Rate-limit key of a request.
 *
 * @param rule - The route's rule.
 * @param ipKey - Hashed IP.
 * @param session - Session, if any.
 * @param params - Raw path params.
 * @returns The counter key.
 */
const rateLimitKey = (
  rule: RouteRateLimit,
  ipKey: string,
  session: SessionContext | null,
  params: Record<string, unknown>,
): string => {
  if (rule.by === "ip" || !session) return `ip:${ipKey}`;
  if (rule.by === "user") return `user:${session.userId}`;
  return `user:${session.userId}:${String(params[rule.param ?? ""] ?? "")}`;
};

/**
 * Runs one request through every step of the layer.
 *
 * @param route - Matched route.
 * @param request - Incoming request.
 * @param response - Server response.
 * @param requestId - Request id.
 * @param now - Request start time.
 * @param log - Request logger.
 * @returns The handler's result, or a replayed one.
 */
const runRoute = async (
  route: AnyRouteDefinition,
  request: NextApiRequest,
  requestId: string,
  now: Date,
  log: Logger,
): Promise<RouteResult> => {
  const database = await getDatabase();
  const ipKey = hashKey(readClientIp(request));
  let session: SessionContext | null = null;
  if (route.access.kind === "session") {
    const token = readSessionToken(request.headers.cookie);
    session = token ? await readSession(database, token, now) : null;
    if (!session)
      throw new ApiError(401, ERROR_CODES.UNAUTHENTICATED, "No valid session");
    const { capability } = route.access;
    if (capability && !session.capabilities.includes(capability))
      throw new ApiError(
        403,
        ERROR_CODES.FORBIDDEN_ROLE,
        `Role ${session.role} lacks ${capability}`,
      );
  }
  if (MUTATING_METHODS.has(route.method)) {
    assertSameOrigin(request);
    const epoch = readEpochHeader(request.headers[EPOCH_HEADER]);
    if (session && epoch !== null && !route.epochExempt)
      await assertEpoch(database, epoch);
  }
  const { params: rawParams, query: rawQuery } = splitQuery(
    route,
    request.query,
  );
  if (route.rateLimit)
    await consumeRateLimit(
      database,
      route.rateLimit.routeClass,
      rateLimitKey(route.rateLimit, ipKey, session, rawParams),
      now,
    );
  const params = parseWith("params", route.params, rawParams);
  const query = parseWith("query", route.query, rawQuery);
  let body: unknown;
  let rawBody: Buffer = Buffer.alloc(0);
  if (route.body) {
    const contentType = request.headers["content-type"] ?? "";
    if (!/^application\/json(\s*;|$)/i.test(contentType))
      throw new ApiError(
        415,
        ERROR_CODES.UNSUPPORTED_MEDIA_TYPE,
        "Body must be application/json",
      );
    rawBody = await readRawBody(
      request,
      route.bodyLimitBytes ?? SERVER_CONFIG.http.bodyLimitBytes,
    );
    const parsed = parseJsonBody(rawBody, {
      maxDepth: SERVER_CONFIG.http.maxJsonDepth,
      maxNodes: SERVER_CONFIG.http.maxJsonNodes,
    });
    body = parseWith("body", route.body, parsed);
  }
  const context = {
    params,
    query,
    body,
    session,
    database,
    request,
    requestId,
    log,
    now,
    ipKey,
  };
  const idempotencyKey =
    route.idempotent && session
      ? readIdempotencyKey(request.headers["idempotency-key"])
      : null;
  if (!idempotencyKey || !session) return route.handler(context);
  const routeName = `${route.method} ${route.path}`;
  const requestHash = hashRequest(route.method, request.url ?? "", rawBody);
  const stored = await findStoredResponse(
    database,
    session.userId,
    idempotencyKey,
    routeName,
    requestHash,
    now,
  );
  if (stored)
    return {
      status: stored.status,
      body: stored.body ?? undefined,
      headers: { "Idempotent-Replayed": "true" },
    };
  const result = await route.handler(context);
  if (!("stream" in result) && result.status < 500)
    await storeResponse(database, {
      userId: session.userId,
      key: idempotencyKey,
      route: routeName,
      requestHash,
      status: result.status,
      body: result.body ?? null,
    });
  return result;
};

/**
 * Builds the Next API handler of one `pages/api` file.
 *
 * @param routes - Every route of the file; all share one path template, one per method.
 * @returns The handler, with `routes` attached for the registry and OpenAPI.
 * @throws Error at import when the routes disagree on the path or repeat a method.
 */
export const createEndpoint = (
  routes: readonly AnyRouteDefinition[],
): Endpoint => {
  const paths = new Set(routes.map((route) => route.path));
  const methods = routes.map((route) => route.method);
  if (paths.size !== 1 || new Set(methods).size !== methods.length)
    throw new Error(
      `Endpoint routes must share one path and differ by method: ${[...paths].join(", ")}`,
    );
  const allow = methods.join(", ");
  const endpoint = async (
    request: NextApiRequest,
    response: NextApiResponse,
  ) => {
    const started = Date.now();
    const now = new Date(started);
    const requestId = createRequestId();
    const route = routes.find(
      (candidate) => candidate.method === request.method,
    );
    const routeName = `${request.method} ${routes[0].path}`;
    const log = logger.child({ requestId, route: routeName });
    for (const { key, value } of API_SECURITY_HEADERS)
      response.setHeader(key, value);
    response.setHeader("X-Request-Id", requestId);
    response.setHeader("Cache-Control", "no-store");
    let status = 500;
    try {
      if (!route)
        throw new ApiError(
          405,
          ERROR_CODES.METHOD_NOT_ALLOWED,
          "Method not allowed on this path",
          {
            headers: { Allow: allow },
          },
        );
      const result = await runRoute(route, request, requestId, now, log);
      status = result.status;
      if ("stream" in result) await sendStream(response, result);
      else sendJson(response, result.status, result.body, result.headers);
    } catch (error) {
      if (error instanceof ApiError) {
        status = error.status;
        sendJson(
          response,
          status,
          errorBody(error, requestId),
          error.options.headers,
        );
      } else if (isDatabaseUnavailable(error)) {
        status = 503;
        log.error("database unavailable", {}, error);
        sendJson(
          response,
          status,
          errorBody(
            new ApiError(
              503,
              ERROR_CODES.DATABASE_UNAVAILABLE,
              "Database unreachable",
            ),
            requestId,
          ),
        );
      } else {
        status = 500;
        log.error("unhandled error", {}, error);
        if (!response.headersSent)
          sendJson(
            response,
            status,
            errorBody(
              new ApiError(
                500,
                ERROR_CODES.INTERNAL_ERROR,
                "Unexpected server error",
              ),
              requestId,
            ),
          );
        else response.destroy();
      }
    } finally {
      log.info("request", { status, durationMs: Date.now() - started });
    }
  };
  return Object.assign(endpoint, { routes });
};
