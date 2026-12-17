/**
 * Test harness of the server: an in-memory database, in-memory storage, and a way to call an
 * endpoint as Next would (a readable request, a writable response) without a running server.
 */
import { Readable, Writable } from "node:stream";
import type { NextApiRequest, NextApiResponse } from "next";
import { openPgliteDatabase, setDatabase, type Database } from "@/server/db";
import type { Endpoint } from "@/server/http/route";
import { setStorage, type ObjectStorage } from "@/server/storage";

/** Origin the fake requests come from. */
export const TEST_ORIGIN = "https://workspace.test";

/** Closers of the databases opened by the current test file. */
const openDatabases: (() => Promise<void>)[] = [];

/**
 * Opens a migrated in-memory database and makes it the process database; `test/serverSetup.ts`
 * closes it after the file's tests.
 *
 * @returns The database.
 */
export const useTestDatabase = async (): Promise<Database> => {
  const { database, close } = await openPgliteDatabase();
  setDatabase(database);
  openDatabases.push(close);
  return database;
};

/**
 * Closes every database the current test file opened.
 */
export const closeTestDatabases = async (): Promise<void> => {
  setDatabase(null);
  await Promise.all(openDatabases.splice(0).map((close) => close()));
};

/**
 * In-memory storage, installed as the process storage.
 *
 * @returns The adapter and its map of keys to bytes.
 */
export const useMemoryStorage = (): {
  storage: ObjectStorage;
  objects: Map<string, Uint8Array>;
} => {
  const objects = new Map<string, Uint8Array>();
  const storage: ObjectStorage = {
    kind: "local",
    get: async (key) => {
      const bytes = objects.get(key);
      return bytes
        ? {
            body: Readable.from([Buffer.from(bytes)]),
            contentLength: bytes.length,
          }
        : null;
    },
    put: async (key, bytes) => {
      objects.set(key, bytes);
    },
    list: async (prefix) =>
      [...objects.keys()].filter((key) => key.startsWith(`${prefix}/`)),
    delete: async (key) => {
      objects.delete(key);
    },
  };
  setStorage(storage);
  return { storage, objects };
};

/** A captured response. */
export interface CapturedResponse {
  status: number;
  headers: Record<string, string | string[]>;
  text: string;
  json: unknown;
}

/** Writable stand-in for `ServerResponse`. */
class CapturingResponse extends Writable {
  statusCode = 200;
  headersSent = false;
  readonly headers: Record<string, string | string[]> = {};
  readonly chunks: Buffer[] = [];

  setHeader(name: string, value: string | string[]) {
    this.headers[name.toLowerCase()] = value;
    return this;
  }

  getHeader(name: string) {
    return this.headers[name.toLowerCase()];
  }

  override _write(
    chunk: Buffer,
    _encoding: BufferEncoding,
    callback: () => void,
  ) {
    this.headersSent = true;
    this.chunks.push(Buffer.from(chunk));
    callback();
  }
}

/** A fake request. */
export interface TestRequest {
  method: string;
  url: string;
  /** Next's merged query: path params and query string. */
  query?: Record<string, string | string[]>;
  headers?: Record<string, string>;
  /** JSON body (serialized) or raw text. */
  body?: unknown;
  /** Send `Origin: TEST_ORIGIN` and `Host` matching it (default true). */
  sameOrigin?: boolean;
  cookie?: string;
}

/**
 * Calls an endpoint and captures the answer.
 *
 * @param endpoint - The endpoint.
 * @param request - Method, URL, query, headers, body, cookie.
 * @returns Status, headers, text and parsed JSON (`undefined` when not JSON).
 */
export const callEndpoint = async (
  endpoint: Endpoint,
  request: TestRequest,
): Promise<CapturedResponse> => {
  const raw =
    request.body === undefined
      ? Buffer.alloc(0)
      : Buffer.from(
          typeof request.body === "string"
            ? request.body
            : JSON.stringify(request.body),
        );
  const headers: Record<string, string> = {
    host: new URL(TEST_ORIGIN).host,
    ...(request.sameOrigin === false ? {} : { origin: TEST_ORIGIN }),
    ...(request.body === undefined
      ? {}
      : { "content-type": "application/json" }),
    ...(request.cookie ? { cookie: request.cookie } : {}),
    ...Object.fromEntries(
      Object.entries(request.headers ?? {}).map(([key, value]) => [
        key.toLowerCase(),
        value,
      ]),
    ),
  };
  const incoming = Object.assign(Readable.from(raw.length ? [raw] : []), {
    method: request.method,
    url: request.url,
    query: request.query ?? {},
    headers,
    socket: { remoteAddress: "203.0.113.7" },
  }) as unknown as NextApiRequest;
  const response = new CapturingResponse();
  const finished = new Promise<void>((resolve) =>
    response.on("finish", () => resolve()),
  );
  await endpoint(incoming, response as unknown as NextApiResponse);
  await finished;
  const text = Buffer.concat(response.chunks).toString("utf8");
  let json: unknown;
  try {
    json = text ? JSON.parse(text) : undefined;
  } catch {
    json = undefined;
  }
  return { status: response.statusCode, headers: response.headers, text, json };
};

/**
 * Pulls the session cookie pair out of a `Set-Cookie` header.
 *
 * @param response - A sign-in response.
 * @returns `name=value` for the `Cookie` header.
 */
export const sessionCookieFrom = (response: CapturedResponse): string =>
  String(response.headers["set-cookie"]).split(";")[0];
