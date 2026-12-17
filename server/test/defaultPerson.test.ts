/**
 * The default user: the person every sign-in opens as, and the only account data served before
 * sign-in (the sign-in card). Catches a card that shows a stale or foreign person, a sign-in that
 * lands on another account, and a card that invents a person when none is marked default.
 */
import { hash } from "@node-rs/argon2";
import { eq } from "drizzle-orm";
import {
  readDefaultPerson,
  PREFERENCES_STATE_KEY,
} from "@/server/auth/session";
import { sessionEndpoint } from "@/server/auth/routes";
import type { Database } from "@/server/db";
import { users, userState } from "@/server/db/schema";
import { meEndpoint } from "@/server/me/routes";
import {
  callEndpoint,
  sessionCookieFrom,
  useMemoryStorage,
  useTestDatabase,
} from "@/server/test/harness";
import { markKey, signInPersonOf } from "@/modules/user/mark";

const PASSWORD = "rad-fixture-pass";
const HASH_VARIABLE = "AUTH_PASSWORD_HASH_RADIOLOGIST";
let database: Database;

const signIn = () =>
  callEndpoint(sessionEndpoint, {
    method: "POST",
    url: "/api/session",
    body: { password: PASSWORD },
    headers: { "x-forwarded-for": "198.51.100.7" },
  });

beforeAll(async () => {
  useMemoryStorage();
  database = await useTestDatabase();
  process.env[HASH_VARIABLE] = await hash(PASSWORD, {
    memoryCost: 1024,
    timeCost: 1,
  });
});

afterAll(() => {
  delete process.env[HASH_VARIABLE];
});

describe("default user", () => {
  it("serves no person before any user is marked default", async () => {
    expect(await readDefaultPerson(database)).toBeNull();
  });

  it("signs every sign-in in as the default user, whoever else exists", async () => {
    await database.insert(users).values({
      displayName: "Jane Roe",
      handle: "jane",
      avatarSeed: "jane-seed",
      isDefault: true,
    });
    await database.insert(users).values({
      displayName: "Other Person",
      handle: "other",
      avatarSeed: "other-seed",
    });
    const response = await signIn();
    expect(response.status).toBe(201);
    const me = await callEndpoint(meEndpoint, {
      method: "GET",
      url: "/api/me",
      cookie: sessionCookieFrom(response),
    });
    expect(me.json).toMatchObject({ user: { displayName: "Jane Roe" } });
  });

  it("serves the default user's card as last drawn, and nothing beyond it", async () => {
    const [jane] = await database
      .select({ id: users.id })
      .from(users)
      .where(eq(users.handle, "jane"));
    const identity = `${jane.id}:radiologist`;
    await database.insert(userState).values({
      userId: jane.id,
      key: PREFERENCES_STATE_KEY,
      value: {
        profile: {
          likeness: false,
          redraws: {
            [markKey(identity, "likeness")]: 2,
            [markKey(identity, "letters")]: 3,
          },
        },
      },
    });
    const person = await readDefaultPerson(database);
    expect(person).toMatchObject({
      displayName: "Jane Roe",
      lastRole: "radiologist",
    });
    expect(signInPersonOf(person!)).toEqual({
      displayName: "Jane Roe",
      avatarSeed: "jane-seed:radiologist#2",
      showLikeness: false,
      tint: 3,
    });
  });
});
