/**
 * The professional title of the profile and the signer line of the report PDF. Breaks if the API
 * stores a title it should refuse (too long, non-Latin, markup), if an emptied title is not cleared,
 * if the boot seed overwrites a title the user set or cleared, or if the PDF prints a title the
 * profile does not carry or drops one it does.
 */
import { hash } from "@node-rs/argon2";
import { eq } from "drizzle-orm";
import { sessionEndpoint } from "@/server/auth/routes";
import { ensureDefaultUser } from "@/server/auth/session";
import type { Database } from "@/server/db";
import { users } from "@/server/db/schema";
import { meEndpoint } from "@/server/me/routes";
import { formatSignerName } from "@/server/pdf/signer";
import {
  callEndpoint,
  sessionCookieFrom,
  useMemoryStorage,
  useTestDatabase,
} from "@/server/test/harness";

const PASSWORD = "rad-fixture-pass";
const HASH_VARIABLE = "AUTH_PASSWORD_HASH_RADIOLOGIST";
let cookie: string;
let database: Database;

const storedTitle = async () => {
  const [row] = await database
    .select({ title: users.title })
    .from(users)
    .where(eq(users.isDefault, true));
  return row.title;
};

const patchTitle = (title: unknown) =>
  callEndpoint(meEndpoint, {
    method: "PATCH",
    url: "/api/me",
    body: { title },
    cookie,
    headers: { "idempotency-key": crypto.randomUUID() },
  });

beforeAll(async () => {
  useMemoryStorage();
  database = await useTestDatabase();
  process.env[HASH_VARIABLE] = await hash(PASSWORD, {
    memoryCost: 1024,
    timeCost: 1,
  });
  cookie = sessionCookieFrom(
    await callEndpoint(sessionEndpoint, {
      method: "POST",
      url: "/api/session",
      body: { password: PASSWORD },
      headers: { "x-forwarded-for": "198.51.100.9" },
    }),
  );
});

afterAll(() => {
  delete process.env[HASH_VARIABLE];
});

describe("profile title", () => {
  /** The default user starts with the config's title, so the PDF reads "John Doe, MD". */
  it("starts with the config's title for the default user", async () => {
    const me = await callEndpoint(meEndpoint, {
      method: "GET",
      url: "/api/me",
      cookie,
    });
    expect(me.json).toMatchObject({
      user: { displayName: "John Doe", title: "MD" },
    });
  });

  it("stores a trimmed title and answers with the profile", async () => {
    const response = await patchTitle("  MD, PhD ");
    expect(response.status).toBe(200);
    expect(response.json).toMatchObject({ title: "MD, PhD" });
  });

  it("refuses a title that is too long, non-Latin or carries markup, keeping the stored one", async () => {
    for (const title of ["M".repeat(41), "Д-р мед. наук", "<b>MD</b>", 7])
      expect((await patchTitle(title)).status).toBe(422);
    const me = await callEndpoint(meEndpoint, {
      method: "GET",
      url: "/api/me",
      cookie,
    });
    expect(me.json).toMatchObject({ user: { title: "MD, PhD" } });
  });

  it("clears the title when it is emptied, and the boot seed leaves it cleared", async () => {
    const response = await patchTitle("   ");
    expect(response.status).toBe(200);
    expect(response.json).toMatchObject({ title: null });
    await ensureDefaultUser(database);
    expect(await storedTitle()).toBe("");
  });

  /** A profile that never had a title (`null`) gets the config's one on the next boot. */
  it("seeds the config's title only while the profile never had one", async () => {
    await database.update(users).set({ title: null });
    await ensureDefaultUser(database);
    expect(await storedTitle()).toBe("MD");
    await patchTitle("DO");
    await ensureDefaultUser(database);
    expect(await storedTitle()).toBe("DO");
  });
});

describe("PDF signer line", () => {
  it("prints the name, a comma and the title when the profile has one", () => {
    expect(formatSignerName("John Doe", "MD")).toBe("John Doe, MD");
    expect(formatSignerName("John Doe", "MD, PhD")).toBe("John Doe, MD, PhD");
  });

  it("prints the name alone without a title", () => {
    expect(formatSignerName("John Doe", null)).toBe("John Doe");
    expect(formatSignerName("John Doe", "  ")).toBe("John Doe");
  });
});
