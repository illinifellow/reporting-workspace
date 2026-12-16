/**
 * Sign-in, roles and sessions: the password picks the role, the role's capabilities gate routes,
 * sessions expire when idle or old and end on sign-out, and repeated failures pause sign-in. Breaks if
 * a wrong password opens a session, a role reaches a route it lacks, or a dead session still works.
 */
import { hash } from "@node-rs/argon2";
import { capabilitiesOf, SERVER_CONFIG } from "@/server/config";
import { resolvePasswordRole } from "@/server/auth/password";
import { readSession } from "@/server/auth/session";
import type { Database } from "@/server/db";
import { sessionEndpoint } from "@/server/auth/routes";
import { meEndpoint } from "@/server/me/routes";
import { openApiEndpoint } from "@/server/openapi/routes";
import {
  callEndpoint,
  sessionCookieFrom,
  useMemoryStorage,
  useTestDatabase,
} from "@/server/test/harness";

const PASSWORDS = {
  radiologist: "rad-fixture-pass",
  tester: "tester-fixture-pass",
  admin: "admin-fixture-pass",
};
const ENVIRONMENT: Record<string, string> = {};
let database: Database;

const signIn = (password: string, ip = "198.51.100.1") =>
  callEndpoint(sessionEndpoint, {
    method: "POST",
    url: "/api/session",
    body: { password },
    headers: { "x-forwarded-for": ip },
  });

beforeAll(async () => {
  useMemoryStorage();
  database = await useTestDatabase();
  for (const [role, password] of Object.entries(PASSWORDS)) {
    const variable = `AUTH_PASSWORD_HASH_${role.toUpperCase()}`;
    ENVIRONMENT[variable] = await hash(password, {
      memoryCost: 1024,
      timeCost: 1,
    });
    process.env[variable] = ENVIRONMENT[variable];
  }
});

afterAll(() => {
  for (const role of Object.keys(PASSWORDS))
    delete process.env[`AUTH_PASSWORD_HASH_${role.toUpperCase()}`];
});

describe("role resolution", () => {
  it("maps each password to its role and anything else to none", async () => {
    expect(await resolvePasswordRole(PASSWORDS.radiologist, ENVIRONMENT)).toBe(
      "radiologist",
    );
    expect(await resolvePasswordRole(PASSWORDS.tester, ENVIRONMENT)).toBe(
      "tester",
    );
    expect(await resolvePasswordRole(PASSWORDS.admin, ENVIRONMENT)).toBe(
      "admin",
    );
    expect(await resolvePasswordRole("guess", ENVIRONMENT)).toBeNull();
  });

  it("refuses sign-in with 503 when no hash is configured", async () => {
    await expect(resolvePasswordRole("anything", {})).rejects.toMatchObject({
      status: 503,
      code: "AUTH_NOT_CONFIGURED",
    });
  });
});

describe("sessions and capabilities", () => {
  it("signs in with an httpOnly Secure SameSite=Strict cookie and reports the role", async () => {
    const response = await signIn(PASSWORDS.radiologist);
    expect(response.status).toBe(201);
    expect(response.json).toEqual({
      role: "radiologist",
      capabilities: capabilitiesOf("radiologist"),
    });
    expect(String(response.headers["set-cookie"])).toMatch(
      /HttpOnly; Secure; SameSite=Strict/,
    );
    const me = await callEndpoint(meEndpoint, {
      method: "GET",
      url: "/api/me",
      cookie: sessionCookieFrom(response),
    });
    expect(me.json).toMatchObject({
      role: "radiologist",
      user: { displayName: "John Doe" },
    });
  });

  it("gates the API docs by capability: radiologist refused, tester and admin allowed", async () => {
    const statusFor = async (password: string) =>
      (
        await callEndpoint(openApiEndpoint, {
          method: "GET",
          url: "/api/openapi.json",
          cookie: sessionCookieFrom(await signIn(password)),
        })
      ).status;
    expect(await statusFor(PASSWORDS.radiologist)).toBe(403);
    expect(await statusFor(PASSWORDS.tester)).toBe(200);
    expect(await statusFor(PASSWORDS.admin)).toBe(200);
  });

  it("answers 401 without a session and after sign-out", async () => {
    expect(
      (await callEndpoint(meEndpoint, { method: "GET", url: "/api/me" }))
        .status,
    ).toBe(401);
    const cookie = sessionCookieFrom(await signIn(PASSWORDS.admin));
    const signOut = await callEndpoint(sessionEndpoint, {
      method: "DELETE",
      url: "/api/session",
      cookie,
    });
    expect(signOut.status).toBe(204);
    expect(
      (
        await callEndpoint(meEndpoint, {
          method: "GET",
          url: "/api/me",
          cookie,
        })
      ).status,
    ).toBe(401);
  });

  it("ends a session after the idle limit and after the absolute limit", async () => {
    const cookie = sessionCookieFrom(await signIn(PASSWORDS.tester));
    const token = cookie.split("=")[1];
    const { idleSeconds, absoluteSeconds } = SERVER_CONFIG.session;
    const later = (seconds: number) => new Date(Date.now() + seconds * 1000);
    expect(
      await readSession(database, token, later(idleSeconds - 60)),
    ).not.toBeNull();
    expect(
      await readSession(database, token, later(idleSeconds * 2 - 120)),
    ).not.toBeNull();
    expect(
      await readSession(database, token, later(idleSeconds * 4)),
    ).toBeNull();
    expect(
      await readSession(database, token, later(absoluteSeconds + 1)),
    ).toBeNull();
  });

  it("pauses sign-in from an IP after repeated failures, even for the right password", async () => {
    const ip = "198.51.100.99";
    const statuses: number[] = [];
    for (
      let attempt = 0;
      attempt <= SERVER_CONFIG.signInBackoff.freeAttempts;
      attempt += 1
    )
      statuses.push((await signIn("wrong", ip)).status);
    expect(statuses.every((status) => status === 401)).toBe(true);
    const blocked = await signIn(PASSWORDS.radiologist, ip);
    expect(blocked.status).toBe(429);
    expect(Number(blocked.headers["retry-after"])).toBeGreaterThan(0);
  });
});
