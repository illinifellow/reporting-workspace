/**
 * The route layer end to end on an in-memory database: dispatch, validation, error mapping, origin
 * check, rate limit and idempotent replay. Breaks if a malformed, oversized, foreign or repeated
 * request reaches a handler, or an unexpected failure leaks details instead of a 500 contract body.
 */
import { z } from "zod";
import { setLogSink } from "@/modules/logger";
import { createEndpoint, defineRoute } from "@/server/http/route";
import {
  callEndpoint,
  sessionCookieFrom,
  useMemoryStorage,
  useTestDatabase,
} from "@/server/test/harness";
import { signInRoute } from "@/server/auth/routes";
import { hash } from "@node-rs/argon2";
import { SERVER_CONFIG } from "@/server/config";

const logLines: string[] = [];
let counter = 0;

// The echo route takes a small body, declared the way every route's cap is: by its id.
SERVER_CONFIG.http.bodyLimits["test.echo"] = 200;

const echoEndpoint = createEndpoint([
  defineRoute({
    id: "test.echo",
    method: "POST",
    path: "/api/test/{id}",
    summary: "Echo",
    tags: ["test"],
    access: { kind: "public" },
    params: z.object({ id: z.uuid() }).strict(),
    query: z.object({ mode: z.enum(["a", "b"]).optional() }).strict(),
    body: z.object({ name: z.string().max(10) }).strict(),
    responses: { 200: { description: "ok" } },
    handler: async ({ params, query, body }) => ({
      status: 200,
      body: { params, query, body },
    }),
  }),
  defineRoute({
    id: "test.crash",
    method: "GET",
    path: "/api/test/{id}",
    summary: "Crash",
    tags: ["test"],
    access: { kind: "public" },
    rateLimit: { routeClass: "reset", by: "ip" },
    responses: { 200: { description: "never" } },
    handler: async () => {
      throw new Error("secret detail");
    },
  }),
]);

const countingEndpoint = createEndpoint([
  defineRoute({
    id: "test.count",
    method: "POST",
    path: "/api/count",
    summary: "Count",
    tags: ["test"],
    access: { kind: "session", capability: "cases.write" },
    idempotent: true,
    body: z.object({ step: z.number().int() }).strict(),
    responses: { 201: { description: "counted" } },
    handler: async ({ body }) => {
      counter += body.step;
      return { status: 201, body: { counter } };
    },
  }),
]);

const sessionEndpoint = createEndpoint([signInRoute]);
const ID = "0193b8f0-0000-7000-8000-000000000001";
let cookie = "";

beforeAll(async () => {
  setLogSink((_level, line) => logLines.push(line));
  useMemoryStorage();
  await useTestDatabase();
  process.env.AUTH_PASSWORD_HASH_RADIOLOGIST = await hash(
    "route-test-password",
    { memoryCost: 1024, timeCost: 1 },
  );
  const signIn = await callEndpoint(sessionEndpoint, {
    method: "POST",
    url: "/api/session",
    body: { password: "route-test-password" },
  });
  cookie = sessionCookieFrom(signIn);
});

afterAll(() => {
  setLogSink(() => undefined);
  delete process.env.AUTH_PASSWORD_HASH_RADIOLOGIST;
});

const post = (
  body: unknown,
  extra: Partial<Parameters<typeof callEndpoint>[1]> = {},
) =>
  callEndpoint(echoEndpoint, {
    method: "POST",
    url: `/api/test/${ID}`,
    query: { id: ID },
    body,
    ...extra,
  });

describe("route layer", () => {
  it("passes validated params, query and body to the handler", async () => {
    const response = await post(
      { name: "ok" },
      { query: { id: ID, mode: "a" } },
    );
    expect(response.status).toBe(200);
    expect(response.json).toEqual({
      params: { id: ID },
      query: { mode: "a" },
      body: { name: "ok" },
    });
    expect(response.headers["x-request-id"]).toMatch(/^req_/);
    expect(response.headers["content-security-policy"]).toContain(
      "frame-ancestors 'none'",
    );
  });

  it("answers 405 with Allow for an unknown method", async () => {
    const response = await callEndpoint(echoEndpoint, {
      method: "DELETE",
      url: "/api/test/x",
      query: { id: ID },
    });
    expect(response.status).toBe(405);
    expect(response.headers.allow).toBe("POST, GET");
  });

  it("answers 422 with paths but no values for extra fields and bad params", async () => {
    const response = await post(
      { name: "ok", admin: true },
      { query: { id: "not-a-uuid" } },
    );
    expect(response.status).toBe(422);
    expect(response.json).toMatchObject({
      error: { code: "VALIDATION_FAILED", issues: [{ path: "params.id" }] },
    });
    expect(response.text).not.toContain("not-a-uuid");
  });

  it("answers 415, 413 and 400 for wrong type, oversized and malformed bodies", async () => {
    expect(
      (await post("x", { headers: { "content-type": "text/plain" } })).status,
    ).toBe(415);
    expect((await post({ name: "x".repeat(500) })).status).toBe(413);
    const malformed = await post("{not json");
    expect(malformed.status).toBe(400);
    expect(malformed.json).toMatchObject({ error: { code: "MALFORMED_JSON" } });
  });

  it("refuses a mutation without a same-origin Origin", async () => {
    const response = await post({ name: "ok" }, { sameOrigin: false });
    expect(response.status).toBe(403);
    expect(response.json).toMatchObject({ error: { code: "ORIGIN_MISMATCH" } });
  });

  it("turns an unexpected failure into a 500 contract body and logs it", async () => {
    const response = await callEndpoint(echoEndpoint, {
      method: "GET",
      url: `/api/test/${ID}`,
      query: { id: ID },
    });
    expect(response.status).toBe(500);
    expect(response.json).toMatchObject({ error: { code: "INTERNAL_ERROR" } });
    expect(response.text).not.toContain("secret detail");
    expect(
      logLines.some(
        (line) =>
          line.includes('"level":"error"') && line.includes("secret detail"),
      ),
    ).toBe(true);
  });

  it("answers 429 with Retry-After once the class limit is reached", async () => {
    const statuses: number[] = [];
    let last;
    for (let index = 0; index < 6; index += 1) {
      last = await callEndpoint(echoEndpoint, {
        method: "GET",
        url: `/api/test/${ID}`,
        query: { id: ID },
      });
      statuses.push(last.status);
    }
    expect(
      statuses.filter((status) => status === 429).length,
    ).toBeGreaterThanOrEqual(1);
    expect(Number(last?.headers["retry-after"])).toBeGreaterThan(0);
  });

  it("applies an idempotent mutation once and replays it", async () => {
    const send = (step: number) =>
      callEndpoint(countingEndpoint, {
        method: "POST",
        url: "/api/count",
        body: { step },
        cookie,
        headers: { "idempotency-key": "action-0001-abc" },
      });
    const first = await send(5);
    const replay = await send(5);
    expect(first.json).toEqual({ counter: 5 });
    expect(replay.json).toEqual({ counter: 5 });
    expect(replay.headers["idempotent-replayed"]).toBe("true");
    expect(counter).toBe(5);
    const reused = await send(7);
    expect(reused.status).toBe(409);
    expect(reused.json).toMatchObject({
      error: { code: "IDEMPOTENCY_KEY_REUSED" },
    });
  });
});
