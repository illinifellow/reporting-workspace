/**
 * Signing and its statistics facts on phantom data: the sign checks ported from the clinical
 * backend, the document-hash guard of an offline sign, the read fact and day roll-up written in the
 * sign transaction, reading intervals with their work stretches, reopening, and the dataset-epoch
 * header, the reader's zone kept from each sign and reopen. Breaks if a report without a Conclusion can be signed, a sign of a document the
 * radiologist did not see goes through, a signed read is missing from the statistics or counted
 * twice after a reopen, an edit made on the reopened version cannot be signed, a sign citing the signed
 * version instead of the reopened one goes through, a replayed interval batch doubles time, or a
 * stale tab writes after a reset.
 */
import { randomUUID } from "node:crypto";
import { hash } from "@node-rs/argon2";
import { and, eq } from "drizzle-orm";
import { runSignChecks } from "@/modules/signcheck";
import { sessionEndpoint } from "@/server/auth/routes";
import {
  casesEndpoint,
  reopenEndpoint,
  signEndpoint,
  versionEndpoint,
  versionsEndpoint,
} from "@/server/cases/routes";
import type { Database } from "@/server/db";
import {
  caseReads,
  cases,
  meta,
  readingIntervals,
  userDailyStats,
  users,
} from "@/server/db/schema";
import { seedPhantomIfEmpty } from "@/server/demo/bootstrap";
import { readingIntervalsEndpoint } from "@/server/intervals/routes";
import { signRulesEndpoint } from "@/server/signcheck/routes";
import {
  callEndpoint,
  sessionCookieFrom,
  useMemoryStorage,
  useTestDatabase,
} from "@/server/test/harness";

let database: Database;
let cookie = "";
let userId = "";

const section = (title: string, text: string) => [
  {
    type: "heading",
    attrs: { level: 2 },
    content: [{ type: "text", text: title }],
  },
  ...(text ? [{ type: "paragraph", content: [{ type: "text", text }] }] : []),
];

const report = (sections: [string, string][]) => ({
  type: "doc",
  content: sections.flatMap(([title, text]) => section(title, text)),
});

const caseIds = async (): Promise<string[]> => {
  const list = await callEndpoint(casesEndpoint, {
    method: "GET",
    url: "/api/cases",
    cookie,
  });
  return (list.json as { cases: { id: string }[] }).cases.map((row) => row.id);
};

const save = (caseId: string, baseSeq: number, document: unknown) =>
  callEndpoint(versionsEndpoint, {
    method: "POST",
    url: `/api/cases/${caseId}/report/versions`,
    query: { id: caseId },
    body: { baseSeq, epoch: 1, document },
    cookie,
  });

const sign = (caseId: string, body: Record<string, unknown>) =>
  callEndpoint(signEndpoint, {
    method: "POST",
    url: `/api/cases/${caseId}/report/sign`,
    query: { id: caseId },
    body: { epoch: 1, ...body },
    cookie,
  });

const postIntervals = (
  intervals: unknown[],
  headers?: Record<string, string>,
) =>
  callEndpoint(readingIntervalsEndpoint, {
    method: "POST",
    url: "/api/reading-intervals",
    body: { intervals },
    cookie,
    headers,
  });

const interval = (caseId: string, start: Date, minutes: number) => ({
  id: randomUUID(),
  caseId,
  startedAt: start.toISOString(),
  endedAt: new Date(start.getTime() + minutes * 60_000).toISOString(),
  activeMs: minutes * 60_000 - 5_000,
});

beforeAll(async () => {
  useMemoryStorage();
  database = await useTestDatabase();
  await seedPhantomIfEmpty(database);
  process.env.AUTH_PASSWORD_HASH_RADIOLOGIST = await hash(
    "signing-fixture-pass",
    {
      memoryCost: 1024,
      timeCost: 1,
    },
  );
  const signIn = await callEndpoint(sessionEndpoint, {
    method: "POST",
    url: "/api/session",
    body: { password: "signing-fixture-pass" },
  });
  cookie = sessionCookieFrom(signIn);
  const [row] = await database
    .select({ assigneeId: cases.assigneeId })
    .from(cases)
    .limit(1);
  userId = row.assigneeId;
});

afterAll(() => {
  delete process.env.AUTH_PASSWORD_HASH_RADIOLOGIST;
});

describe("sign checks", () => {
  it("accepts a report with a filled History and Conclusion", () => {
    expect(
      runSignChecks(
        report([
          ["History", "Pain."],
          ["Findings", "Normal."],
          ["Conclusion", "Normal."],
        ]),
      ),
    ).toEqual([]);
  });

  it("names a missing History and an empty Conclusion, matching titles case-insensitively", () => {
    const issues = runSignChecks(
      report([
        ["findings", "Normal."],
        ["CONCLUSION:", ""],
        ["Clinical history", ""],
      ]),
    );
    expect(issues.map((issue) => issue.code)).toEqual([
      "INDICATION_EMPTY",
      "IMPRESSION_EMPTY",
    ]);
    expect(
      runSignChecks(report([["Findings", "Normal."]])).map(
        (issue) => issue.code,
      ),
    ).toEqual(["INDICATION_MISSING", "IMPRESSION_MISSING"]);
  });

  it("counts a part (level 3) under the Conclusion as its content and checks the last Conclusion", () => {
    const document = {
      type: "doc",
      content: [
        ...section("History", "Pain."),
        ...section("Conclusion", ""),
        {
          type: "heading",
          attrs: { level: 3 },
          content: [{ type: "text", text: "Levels" }],
        },
        {
          type: "paragraph",
          content: [{ type: "text", text: "L4-L5 bulge." }],
        },
      ],
    };
    expect(runSignChecks(document)).toEqual([]);
  });

  it("publishes the rules for the editor", async () => {
    const answer = await callEndpoint(signRulesEndpoint, {
      method: "GET",
      url: "/api/report/sign-rules",
      cookie,
    });
    expect(answer.status).toBe(200);
    expect(
      (answer.json as { rules: { code: string }[] }).rules.map(
        (rule) => rule.code,
      ),
    ).toEqual([
      "INDICATION_MISSING",
      "INDICATION_EMPTY",
      "IMPRESSION_MISSING",
      "IMPRESSION_EMPTY",
    ]);
  });
});

describe("signing", () => {
  it("refuses a report without a Conclusion with 422 and counts the refusal in the read fact", async () => {
    const [caseId] = await caseIds();
    const saved = await save(
      caseId,
      1,
      report([
        ["History", "Pain."],
        ["Findings", "Normal."],
      ]),
    );
    expect(saved.status).toBe(201);
    const refused = await sign(caseId, { seq: 2 });
    expect(refused.status).toBe(422);
    expect(refused.json).toMatchObject({
      error: {
        code: "REPORT_VALIDATION_FAILED",
        issues: [{ code: "IMPRESSION_MISSING" }],
      },
    });
    await save(
      caseId,
      2,
      report([
        ["History", "Pain."],
        ["Findings", "Normal."],
        ["Conclusion", "Normal study."],
      ]),
    );
    const start = new Date(Date.now() - 20 * 60_000);
    expect((await postIntervals([interval(caseId, start, 6)])).status).toBe(
      201,
    );
    const signed = await sign(caseId, {
      seq: 3,
      signals: { lateralityFlags: 1, aiSuggestionsAccepted: 2 },
    });
    expect(signed.status).toBe(200);
    const [fact] = await database
      .select()
      .from(caseReads)
      .where(eq(caseReads.caseId, caseId));
    expect(fact).toMatchObject({
      validationFailures: 1,
      lateralityFlags: 1,
      aiSuggestionsAccepted: 2,
      intervalCount: 1,
      positionInBout: 1,
      reopenedDuringHold: false,
    });
    expect(fact.activeMs).toBe(6 * 60_000 - 5_000);
    const [day] = await database
      .select()
      .from(userDailyStats)
      .where(
        and(
          eq(userDailyStats.userId, userId),
          eq(userDailyStats.date, fact.localDate),
        ),
      );
    const readsOfDay = await database
      .select({ id: caseReads.id })
      .from(caseReads)
      .where(
        and(
          eq(caseReads.userId, userId),
          eq(caseReads.localDate, fact.localDate),
        ),
      );
    expect(day.casesSigned).toBe(readsOfDay.length);
    expect(day.activeMs).toBe(6 * 60_000 - 5_000);
    expect(fact.prefillWordCount).toBeGreaterThan(0);
    expect(fact.findingLevels).toBe(0);
  });

  it("removes the read fact on reopen, signs an edit made on the reopened version and marks it as reopened during hold", async () => {
    const [caseId] = await caseIds();
    const reopened = await callEndpoint(reopenEndpoint, {
      method: "POST",
      url: `/api/cases/${caseId}/report/reopen`,
      query: { id: caseId },
      body: { epoch: 1 },
      cookie,
    });
    expect(reopened.status).toBe(200);
    const { seq: reopenedSeq } = reopened.json as { seq: number };
    expect(reopenedSeq).toBe(5);
    expect(
      await database
        .select()
        .from(caseReads)
        .where(eq(caseReads.caseId, caseId)),
    ).toHaveLength(0);
    expect((await sign(caseId, { seq: 4 })).status).toBe(409);
    const edited = await save(
      caseId,
      reopenedSeq,
      report([
        ["History", "Pain."],
        ["Findings", "Normal."],
        ["Conclusion", "Normal study, no change."],
      ]),
    );
    expect(edited.status).toBe(201);
    expect((await sign(caseId, { seq: reopenedSeq + 1 })).status).toBe(200);
    const facts = await database
      .select()
      .from(caseReads)
      .where(eq(caseReads.caseId, caseId));
    expect(facts).toHaveLength(1);
    expect(facts[0].reopenedDuringHold).toBe(true);
  });

  it("refuses a sign whose document hash is not the latest version's", async () => {
    const [, caseId] = await caseIds();
    const answer = await sign(caseId, { seq: 1, documentHash: "0".repeat(64) });
    expect(answer.status).toBe(409);
    expect(answer.json).toMatchObject({
      error: { code: "SIGN_HASH_MISMATCH" },
    });
  });

  it("returns a version with the URL map of its key images", async () => {
    const [caseId] = await caseIds();
    const answer = await callEndpoint(versionEndpoint, {
      method: "GET",
      url: `/api/cases/${caseId}/report/versions/1`,
      query: { id: caseId, seq: "1" },
      cookie,
    });
    expect(answer.status).toBe(200);
    expect(answer.json).toMatchObject({
      seq: 1,
      kind: "prefill",
      keyImageUrls: {},
    });
  });

  it("pages version metadata with a cursor", async () => {
    const [caseId] = await caseIds();
    const first = await callEndpoint(versionsEndpoint, {
      method: "GET",
      url: `/api/cases/${caseId}/report/versions`,
      query: { id: caseId, limit: "2" },
      cookie,
    });
    const page = first.json as {
      versions: { seq: number }[];
      nextCursor: number;
    };
    expect(page.versions.map((version) => version.seq)).toEqual([7, 6]);
    const second = await callEndpoint(versionsEndpoint, {
      method: "GET",
      url: `/api/cases/${caseId}/report/versions`,
      query: { id: caseId, limit: "2", cursor: String(page.nextCursor) },
      cookie,
    });
    expect(
      (second.json as { versions: { seq: number }[] }).versions.map(
        (version) => version.seq,
      ),
    ).toEqual([5, 4]);
  });

  it("keeps the zone a reopen or sign was sent with as the reader's zone and refuses an unknown one", async () => {
    const [caseId] = await caseIds();
    const reopen = (clientTimezone: string) =>
      callEndpoint(reopenEndpoint, {
        method: "POST",
        url: `/api/cases/${caseId}/report/reopen`,
        query: { id: caseId },
        body: { epoch: 1, clientTimezone },
        cookie,
      });
    const readerZone = async () =>
      (
        await database
          .select({ timezone: users.timezone })
          .from(users)
          .where(eq(users.id, userId))
      )[0].timezone;
    expect((await reopen("Mars/Olympus_Mons")).status).toBe(422);
    const reopened = await reopen("Asia/Tokyo");
    expect(reopened.status).toBe(200);
    expect(await readerZone()).toBe("Asia/Tokyo");
    const { seq } = reopened.json as { seq: number };
    expect(
      (await sign(caseId, { seq, clientTimezone: "America/Chicago" })).status,
    ).toBe(200);
    expect(await readerZone()).toBe("America/Chicago");
  });
});

describe("reading intervals", () => {
  it("joins intervals closer than the break into one bout and opens a new one after it", async () => {
    const [, caseId] = await caseIds();
    const start = new Date("2026-03-02T08:00:00Z");
    const batch = [
      interval(caseId, start, 10),
      interval(caseId, new Date(start.getTime() + 12 * 60_000), 10),
      interval(caseId, new Date(start.getTime() + 60 * 60_000), 10),
    ];
    const answer = await postIntervals(batch);
    expect(answer.status).toBe(201);
    const rows = await database
      .select({ id: readingIntervals.id, boutId: readingIntervals.boutId })
      .from(readingIntervals)
      .where(eq(readingIntervals.caseId, caseId));
    const boutOf = (id: string) => rows.find((row) => row.id === id)?.boutId;
    expect(boutOf(batch[0].id)).toBe(boutOf(batch[1].id));
    expect(boutOf(batch[2].id)).not.toBe(boutOf(batch[0].id));
    const [day] = await database
      .select()
      .from(userDailyStats)
      .where(
        and(
          eq(userDailyStats.userId, userId),
          eq(userDailyStats.date, "2026-03-02"),
        ),
      );
    expect(day).toMatchObject({
      boutCount: 2,
      breakCount: 1,
      activeMs: 3 * (10 * 60_000 - 5_000),
    });
    expect(day.longestBoutMs).toBe(22 * 60_000);
  });

  it("stores a replayed batch once", async () => {
    const [, caseId] = await caseIds();
    const batch = [interval(caseId, new Date("2026-03-03T08:00:00Z"), 5)];
    await postIntervals(batch);
    const again = await postIntervals(batch);
    expect(again.json).toEqual({ inserted: [], duplicates: [batch[0].id] });
  });

  it("refuses an interval whose active time exceeds its span", async () => {
    const [, caseId] = await caseIds();
    const bad = {
      ...interval(caseId, new Date("2026-03-04T08:00:00Z"), 1),
      activeMs: 120_000,
    };
    expect((await postIntervals([bad])).status).toBe(422);
  });

  it("refuses a write carrying a stale X-Dataset-Epoch with 409", async () => {
    const [, caseId] = await caseIds();
    await database.update(meta).set({ datasetEpoch: 2 });
    const answer = await postIntervals(
      [interval(caseId, new Date("2026-03-05T08:00:00Z"), 5)],
      {
        "X-Dataset-Epoch": "1",
      },
    );
    expect(answer.status).toBe(409);
    expect(answer.json).toMatchObject({
      error: { code: "DATASET_EPOCH_STALE", datasetEpoch: 2 },
    });
    await database.update(meta).set({ datasetEpoch: 1 });
  });
});
