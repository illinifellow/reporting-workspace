/**
 * Statistics, user state and the demo reset on phantom data. Breaks if the generated history is not
 * repeatable or loses its built-in patterns (weekly rhythm, morning peak, fatigue, complexity, second
 * looks late in a stretch, the kept draft by region, cases set aside more at the midday peaks), a
 * statistics
 * route answers outside its schema, a stale settings change overwrites a newer one or a replayed
 * queue doubles a revision, or the reset leaves work data behind, empties the statistics, keeps the
 * old epoch, clears settings unasked, or leaves orphaned key image files in storage (or touches
 * the DICOM files there).
 */
import { mkdtemp, readdir } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { hash } from "@node-rs/argon2";
import { count, eq } from "drizzle-orm";
import { sessionEndpoint } from "@/server/auth/routes";
import { casesEndpoint, versionsEndpoint } from "@/server/cases/routes";
import type { Database } from "@/server/db";
import {
  caseReads,
  cases,
  meta,
  reportVersions,
  userDailyStats,
  userState,
} from "@/server/db/schema";
import { seedPhantomIfEmpty } from "@/server/demo/bootstrap";
import { resetEndpoint } from "@/server/demo/routes";
import { stateBatchEndpoint, stateEndpoint } from "@/server/state/routes";
import { buildDemoHistory } from "@/server/stats/history";
import { setAside, type ReadRow } from "@/server/stats/metrics";
import { statsEndpoints } from "@/server/stats/routes";
import { createLocalStorage, setStorage } from "@/server/storage";
import {
  callEndpoint,
  sessionCookieFrom,
  useMemoryStorage,
  useTestDatabase,
} from "@/server/test/harness";

let database: Database;
let cookie = "";
let testerCookie = "";
let userId = "";

const median = (values: number[]) => {
  const sorted = [...values].sort((first, second) => first - second);
  return sorted[Math.floor(sorted.length / 2)];
};

const signIn = async (variable: string, password: string) => {
  process.env[variable] = await hash(password, {
    memoryCost: 1024,
    timeCost: 1,
  });
  const answer = await callEndpoint(sessionEndpoint, {
    method: "POST",
    url: "/api/session",
    body: { password },
  });
  return sessionCookieFrom(answer);
};

const batch = (changes: unknown[]) =>
  callEndpoint(stateBatchEndpoint, {
    method: "POST",
    url: "/api/state/batch",
    body: { changes },
    cookie,
  });

beforeAll(async () => {
  useMemoryStorage();
  database = await useTestDatabase();
  await seedPhantomIfEmpty(database);
  cookie = await signIn("AUTH_PASSWORD_HASH_RADIOLOGIST", "stats-fixture-pass");
  testerCookie = await signIn("AUTH_PASSWORD_HASH_TESTER", "stats-tester-pass");
  const [row] = await database
    .select({ assigneeId: cases.assigneeId })
    .from(cases)
    .limit(1);
  userId = row.assigneeId;
});

afterAll(() => {
  delete process.env.AUTH_PASSWORD_HASH_RADIOLOGIST;
  delete process.env.AUTH_PASSWORD_HASH_TESTER;
});

describe("generated history", () => {
  const now = new Date("2026-12-16T10:00:00Z");
  const history = buildDemoHistory(
    "0193b8f0-0000-7000-8000-000000000001",
    now,
    "Europe/Berlin",
  );

  it("is repeatable and ends at the moment of the seed", () => {
    const again = buildDemoHistory(
      "0193b8f0-0000-7000-8000-000000000001",
      now,
      "Europe/Berlin",
    );
    expect(again.reads.length).toBe(history.reads.length);
    expect(again.reads[100]).toEqual(history.reads[100]);
    const dates = history.days.map((day) => day.date).sort();
    expect(dates[dates.length - 1] <= "2026-12-16").toBe(true);
    expect(history.reads.every((read) => read.signedAt <= now)).toBe(true);
    expect(dates[0] >= "2026-06-16").toBe(true);
    expect(history.reads.length).toBeGreaterThan(1500);
  });

  it("sets interrupted cases aside, more often at the midday peaks", () => {
    const reads = history.reads.map((read) => ({
      ...read,
      caseId: read.caseId ?? null,
      boutId: read.boutId ?? null,
      reopenedDuringHold: false,
    })) as ReadRow[];
    const shareAt = (hours: number[]) => {
      const group = reads.filter((read) => hours.includes(read.localHour));
      return setAside(group, 15 * 60_000).setAside / group.length;
    };
    const all = setAside(reads, 15 * 60_000);
    expect(all.forOtherCases).toBeGreaterThan(50);
    expect(all.medianAwayMs).toBeGreaterThan(5 * 60_000);
    expect(shareAt([10, 11, 14, 15])).toBeGreaterThan(shareAt([8, 9, 12, 13]));
  });

  it("works weekdays far more than weekends", () => {
    const byWeekday = (weekday: number) =>
      history.reads.filter((read) => read.localWeekday === weekday).length;
    expect(byWeekday(3)).toBeGreaterThan(5 * byWeekday(6));
    expect(byWeekday(7)).toBeLessThan(byWeekday(3) / 10);
  });

  it("reads fastest in the morning peak and slows with minutes into a stretch", () => {
    const active = (
      filter: (read: (typeof history.reads)[number]) => boolean,
    ) => median(history.reads.filter(filter).map((read) => read.activeMs));
    expect(active((read) => read.localHour === 10)).toBeLessThan(
      active((read) => read.localHour === 14),
    );
    expect(active((read) => (read.minutesIntoBout ?? 0) < 20)).toBeLessThan(
      active((read) => (read.minutesIntoBout ?? 0) >= 90),
    );
    expect(active((read) => read.priorsCount === 0)).toBeLessThan(
      active((read) => (read.priorsCount ?? 0) >= 3),
    );
  });

  it("lets complexity, stretch length and region drive the new facts", () => {
    const share = (
      filter: (read: (typeof history.reads)[number]) => boolean,
    ) => {
      const reads = history.reads.filter(filter);
      return (
        reads.filter(
          (read) =>
            read.reopenedDuringHold ||
            (read.lateralityFlags ?? 0) > 0 ||
            (read.validationFailures ?? 0) > 0 ||
            (read.conflicts ?? 0) > 0,
        ).length / reads.length
      );
    };
    expect(share((read) => (read.minutesIntoBout ?? 0) < 30)).toBeLessThan(
      share((read) => (read.minutesIntoBout ?? 0) >= 120),
    );
    const kept = (region: string) => {
      const reads = history.reads.filter((read) => read.region === region);
      return (
        reads.reduce((sum, read) => sum + (read.prefillKeptWords ?? 0), 0) /
        reads.reduce((sum, read) => sum + (read.prefillWordCount ?? 0), 0)
      );
    };
    expect(kept("cervical")).toBeLessThan(kept("lumbar"));
    const active = (levels: (count: number) => boolean) =>
      median(
        history.reads
          .filter((read) => levels(read.findingLevels ?? 0))
          .map((read) => read.activeMs),
      );
    expect(active((count) => count === 0)).toBeLessThan(
      active((count) => count >= 3),
    );
  });

  it("keeps historical reads out of the worklist: no case rows", () => {
    expect(history.reads.every((read) => read.caseId === null)).toBe(true);
  });
});

describe("statistics routes", () => {
  it.each(["pace", "speed", "secondlooks", "reporting", "workload"] as const)(
    "answers %s for six months",
    async (name) => {
      const answer = await callEndpoint(statsEndpoints[name], {
        method: "GET",
        url: `/api/stats/${name}?range=6months`,
        query: { range: "6months" },
        cookie,
      });
      expect(answer.status).toBe(200);
    },
  );

  it("compares six months of reads with the expected minutes of their case mix", async () => {
    const answer = await callEndpoint(statsEndpoints.speed, {
      method: "GET",
      url: "/api/stats/speed",
      query: { range: "6months" },
      cookie,
    });
    const body = answer.json as {
      step: string;
      series: { reads: number; medianExpectedMs: number | null }[];
      sittings: { reads: number; costMs: number | null };
    };
    expect(body.step).toBe("week");
    expect(body.sittings.reads).toBeGreaterThan(1500);
    expect(body.sittings.costMs).toBeGreaterThan(0);
    expect(body.series.every((week) => week.medianExpectedMs !== null)).toBe(
      true,
    );
  });

  it("returns the stretches of a historical day from the read facts", async () => {
    const [day] = await database
      .select({ date: userDailyStats.date })
      .from(userDailyStats)
      .where(eq(userDailyStats.userId, userId))
      .limit(1);
    const answer = await callEndpoint(statsEndpoints.bouts, {
      method: "GET",
      url: `/api/stats/bouts?date=${day.date}`,
      query: { date: day.date },
      cookie,
    });
    expect(answer.status).toBe(200);
    const body = answer.json as {
      bouts: { reads: number }[];
      breaks: unknown[];
    };
    expect(body.bouts.length).toBeGreaterThan(0);
    expect(body.breaks.length).toBe(body.bouts.length - 1);
  });

  it("refuses an unknown range", async () => {
    const answer = await callEndpoint(statsEndpoints.workload, {
      method: "GET",
      url: "/api/stats/workload?range=year",
      query: { range: "year" },
      cookie,
    });
    expect(answer.status).toBe(422);
  });
});

describe("user state", () => {
  it("applies new keys, refuses a stale revision with the stored value, and replays safely", async () => {
    const first = await batch([
      {
        id: "c1",
        key: "settings.viewer",
        value: { invert: false },
        baseRevision: 0,
      },
      {
        id: "c2",
        key: "settings.viewer",
        value: { invert: true },
        baseRevision: 1,
      },
    ]);
    expect(first.json).toEqual({
      results: [
        { id: "c1", key: "settings.viewer", status: "applied", revision: 1 },
        { id: "c2", key: "settings.viewer", status: "applied", revision: 2 },
      ],
    });
    const stale = await batch([
      {
        id: "c3",
        key: "settings.viewer",
        value: { invert: false },
        baseRevision: 1,
      },
    ]);
    expect(stale.json).toEqual({
      results: [
        {
          id: "c3",
          key: "settings.viewer",
          status: "stale",
          revision: 2,
          value: { invert: true },
          updatedAt: expect.any(String),
        },
      ],
    });
    const replay = await batch([
      {
        id: "c2",
        key: "settings.viewer",
        value: { invert: true },
        baseRevision: 1,
      },
    ]);
    expect(replay.json).toEqual({
      results: [
        { id: "c2", key: "settings.viewer", status: "applied", revision: 2 },
      ],
    });
    const all = await callEndpoint(stateEndpoint, {
      method: "GET",
      url: "/api/state",
      cookie,
    });
    expect(all.json).toMatchObject({
      entries: [
        { key: "settings.viewer", value: { invert: true }, revision: 2 },
      ],
    });
  });

  it("refuses a malformed key", async () => {
    expect(
      (await batch([{ id: "c4", key: "../etc", value: 1, baseRevision: 0 }]))
        .status,
    ).toBe(422);
  });
});

describe("demo reset", () => {
  it("is refused to a role without demo.reset", async () => {
    const answer = await callEndpoint(resetEndpoint, {
      method: "POST",
      url: "/api/demo/reset",
      body: {},
      cookie,
    });
    expect(answer.status).toBe(403);
  });

  it("restores reports, regenerates statistics, raises the epoch and keeps settings by default", async () => {
    const list = await callEndpoint(casesEndpoint, {
      method: "GET",
      url: "/api/cases",
      cookie,
    });
    const caseId = (list.json as { cases: { id: string }[] }).cases[0].id;
    const [prefill] = await database
      .select({ document: reportVersions.document })
      .from(reportVersions)
      .where(eq(reportVersions.caseId, caseId));
    await callEndpoint(versionsEndpoint, {
      method: "POST",
      url: `/api/cases/${caseId}/report/versions`,
      query: { id: caseId },
      body: { baseSeq: 1, epoch: 1, document: prefill.document },
      cookie,
    });
    await database.delete(caseReads);
    const answer = await callEndpoint(resetEndpoint, {
      method: "POST",
      url: "/api/demo/reset",
      body: {},
      cookie: testerCookie,
      headers: { "X-Dataset-Epoch": "1" },
    });
    expect(answer.status).toBe(200);
    expect(answer.json).toEqual({ datasetEpoch: 2 });
    const [{ versions }] = await database
      .select({ versions: count() })
      .from(reportVersions);
    const [{ seeded }] = await database.select({ seeded: count() }).from(cases);
    expect(versions).toBe(seeded);
    const [{ reads }] = await database
      .select({ reads: count() })
      .from(caseReads);
    expect(reads).toBeGreaterThan(1500);
    const [{ epoch }] = await database
      .select({ epoch: meta.datasetEpoch })
      .from(meta);
    expect(epoch).toBe(2);
    expect(await database.select().from(userState)).toHaveLength(1);
  });

  it("clears settings when asked", async () => {
    const answer = await callEndpoint(resetEndpoint, {
      method: "POST",
      url: "/api/demo/reset",
      body: { resetSettings: true },
      cookie: testerCookie,
    });
    expect(answer.json).toEqual({ datasetEpoch: 3 });
    expect(await database.select().from(userState)).toHaveLength(0);
  });

  /** The reset deletes every key image row, so their files go too; DICOM files stay. */
  it("deletes the key image files from storage and keeps DICOM files", async () => {
    const root = await mkdtemp(path.join(os.tmpdir(), "rw-reset-"));
    const storage = createLocalStorage(root);
    setStorage(storage);
    const bytes = new TextEncoder().encode("x");
    await storage.put("key-images/aaa.webp", bytes, "image/webp");
    await storage.put("key-images/bbb.webp", bytes, "image/webp");
    await storage.put(
      "dicom-web/studies/1/metadata",
      bytes,
      "application/json",
    );
    try {
      const answer = await callEndpoint(resetEndpoint, {
        method: "POST",
        url: "/api/demo/reset",
        body: {},
        cookie: testerCookie,
      });
      expect(answer.status).toBe(200);
      expect(await storage.list("key-images")).toEqual([]);
      expect(await storage.list("dicom-web")).toEqual([
        "dicom-web/studies/1/metadata",
      ]);
      expect(await readdir(path.join(root, "dicom-web/studies/1"))).toEqual([
        "metadata",
      ]);
    } finally {
      useMemoryStorage();
    }
  });
});
