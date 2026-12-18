/**
 * Cases and report versions on phantom data: worklist, detail, append with baseSeq, the stored
 * status transitions (unread → draft → on hold → signed, reopen), locks and conflicts. Breaks if two
 * saves from one base both land, a signed report accepts writes, an expired hold can be reopened, or
 * a document with foreign characters or unknown images is stored.
 */
import { hash } from "@node-rs/argon2";
import { and, eq } from "drizzle-orm";
import { SERVER_CONFIG } from "@/server/config";
import { sessionEndpoint } from "@/server/auth/routes";
import {
  caseEndpoint,
  casesEndpoint,
  reopenEndpoint,
  signEndpoint,
  versionsEndpoint,
} from "@/server/cases/routes";
import { getCaseDetail, reopenReport } from "@/server/cases/service";
import type { Database } from "@/server/db";
import { cases, reportVersions } from "@/server/db/schema";
import { seedPhantomIfEmpty } from "@/server/demo/bootstrap";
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
  { type: "paragraph", content: [{ type: "text", text }] },
];

/** A report that passes the sign checks, with `text` as its findings. */
const doc = (text: string) => ({
  type: "doc",
  content: [
    ...section("History", "Back pain."),
    ...section("Findings", text),
    ...section("Conclusion", "No acute finding."),
  ],
});

const firstCaseId = async () => {
  const list = await callEndpoint(casesEndpoint, {
    method: "GET",
    url: "/api/cases",
    cookie,
  });
  return (list.json as { cases: { id: string }[] }).cases[0].id;
};

const save = (caseId: string, baseSeq: number, document: unknown, epoch = 1) =>
  callEndpoint(versionsEndpoint, {
    method: "POST",
    url: `/api/cases/${caseId}/report/versions`,
    query: { id: caseId },
    body: { baseSeq, epoch, document },
    cookie,
  });

beforeAll(async () => {
  useMemoryStorage();
  database = await useTestDatabase();
  await seedPhantomIfEmpty(database);
  process.env.AUTH_PASSWORD_HASH_RADIOLOGIST = await hash(
    "cases-fixture-pass",
    { memoryCost: 1024, timeCost: 1 },
  );
  const signIn = await callEndpoint(sessionEndpoint, {
    method: "POST",
    url: "/api/session",
    body: { password: "cases-fixture-pass" },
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

describe("cases", () => {
  it("lists the phantom worklist, every case unread with its prefill", async () => {
    const list = await callEndpoint(casesEndpoint, {
      method: "GET",
      url: "/api/cases",
      query: { status: "unread" },
      cookie,
    });
    const rows = (
      list.json as { cases: { status: string; latestSeq: number }[] }
    ).cases;
    expect(rows.length).toBe(8);
    expect(
      rows.every((row) => row.status === "unread" && row.latestSeq === 1),
    ).toBe(true);
  });

  it("returns the case with report, history and priors", async () => {
    const caseId = await firstCaseId();
    const detail = await callEndpoint(caseEndpoint, {
      method: "GET",
      url: `/api/cases/${caseId}`,
      query: { id: caseId },
      cookie,
    });
    expect(detail.status).toBe(200);
    expect(detail.json).toMatchObject({
      report: { seq: 1, kind: "prefill" },
      history: [{ seq: 1 }],
      datasetEpoch: 1,
    });
  });

  it("moves unread to draft on the first save and refuses a second save from the same base", async () => {
    const caseId = await firstCaseId();
    const first = await save(caseId, 1, doc("Normal alignment."));
    expect(first.status).toBe(201);
    expect(first.json).toMatchObject({
      version: { seq: 2, kind: "edit" },
      status: "draft",
    });
    const stale = await save(caseId, 1, doc("Other tab."));
    expect(stale.status).toBe(409);
    expect(stale.json).toMatchObject({
      error: { code: "REPORT_VERSION_CONFLICT", latest: { seq: 2 } },
    });
  });

  it("refuses non-Latin text, unknown key images and a stale dataset epoch", async () => {
    const caseId = await firstCaseId();
    const { latestSeq } = (
      await getCaseDetail(database, caseId, userId, new Date())
    ).case;
    expect(
      (await save(caseId, latestSeq, doc("Грыжа L4-L5"))).json,
    ).toMatchObject({ error: { code: "NON_LATIN_TEXT" } });
    const withImage = {
      type: "doc",
      content: [
        {
          type: "keyImage",
          attrs: { id: "0193b8f0-0000-7000-8000-00000000abcd" },
          content: [{ type: "caption" }],
        },
      ],
    };
    expect((await save(caseId, latestSeq, withImage)).json).toMatchObject({
      error: { code: "UNKNOWN_KEY_IMAGE" },
    });
    expect(
      (await save(caseId, latestSeq, doc("Fine."), 99)).json,
    ).toMatchObject({ error: { code: "DATASET_EPOCH_STALE" } });
    expect(
      (
        await save(caseId, latestSeq, {
          type: "doc",
          content: [{ type: "script", text: "x" }],
        })
      ).status,
    ).toBe(422);
  });

  it("signs into a hold, locks writes, reopens to draft and signs again", async () => {
    const caseId = await firstCaseId();
    const { latestSeq } = (
      await getCaseDetail(database, caseId, userId, new Date())
    ).case;
    const sign = (seq: number) =>
      callEndpoint(signEndpoint, {
        method: "POST",
        url: `/api/cases/${caseId}/report/sign`,
        query: { id: caseId },
        body: { seq, epoch: 1 },
        cookie,
      });
    const signed = await sign(latestSeq);
    expect(signed.json).toMatchObject({
      status: "on_hold",
      seq: latestSeq + 1,
    });
    expect((await save(caseId, latestSeq + 1, doc("Late edit."))).status).toBe(
      423,
    );
    const reopened = await callEndpoint(reopenEndpoint, {
      method: "POST",
      url: `/api/cases/${caseId}/report/reopen`,
      query: { id: caseId },
      body: { epoch: 1 },
      cookie,
    });
    expect(reopened.json).toEqual({ status: "draft", seq: latestSeq + 2 });
    const [reopenedVersion] = await database
      .select({ kind: reportVersions.kind, stats: reportVersions.stats })
      .from(reportVersions)
      .where(
        and(
          eq(reportVersions.caseId, caseId),
          eq(reportVersions.seq, latestSeq + 2),
        ),
      );
    expect(reopenedVersion.kind).toBe("reopened");
    expect(reopenedVersion.stats).toMatchObject({
      charsAdded: 0,
      charsRemoved: 0,
    });
    expect((await sign(latestSeq + 2)).status).toBe(200);
  });

  it("finalizes an expired hold lazily and refuses reopening it", async () => {
    const caseId = await firstCaseId();
    const afterHold = new Date(
      Date.now() + (SERVER_CONFIG.report.holdSeconds + 5) * 1000,
    );
    await expect(
      reopenReport(database, { caseId, userId, epoch: 1 }, afterHold),
    ).rejects.toMatchObject({
      status: 409,
      code: "HOLD_EXPIRED",
    });
    const [row] = await database
      .select({ status: cases.status })
      .from(cases)
      .where(eq(cases.id, caseId));
    expect(row.status).toBe("signed");
  });

  it("refuses another user's case with 403", async () => {
    const caseId = await firstCaseId();
    await expect(
      getCaseDetail(
        database,
        caseId,
        "0193b8f0-0000-7000-8000-0000000000ff",
        new Date(),
      ),
    ).rejects.toMatchObject({
      status: 403,
      code: "CASE_FORBIDDEN",
    });
  });
});

describe("worklist paging", () => {
  type Page = {
    cases: { id: string; status: string; patientName: string }[];
    nextCursor: string | null;
    totals: Record<string, number>;
    unfilteredTotals: Record<string, number>;
    datasetEpoch: number;
  };

  const page = async (query: Record<string, string | string[]>) => {
    const answer = await callEndpoint(casesEndpoint, {
      method: "GET",
      url: "/api/cases",
      query,
      cookie,
    });
    return { status: answer.status, body: answer.json as Page };
  };

  /** Walks every page of a sort, returning the ids in order. */
  const walk = async (query: Record<string, string | string[]>) => {
    const ids: string[] = [];
    let cursor: string | null = null;
    do {
      const { body }: { body: Page } = await page({
        ...query,
        ...(cursor ? { cursor } : {}),
      });
      ids.push(...body.cases.map((row) => row.id));
      cursor = body.nextCursor;
    } while (cursor);
    return ids;
  };

  it("pages through every sort by keyset without losing or repeating a case", async () => {
    for (const sort of [
      "patientName",
      "ageYears",
      "region",
      "studyDate",
      "priorsCount",
      "status",
      "updatedAt",
      "accession",
      "description",
      "receivedAt",
      "waiting",
      "keyImagesCount",
    ])
      for (const order of ["asc", "desc"]) {
        const whole = await page({ sort, order, limit: "50" });
        const paged = await walk({ sort, order, limit: "3" });
        expect(paged).toEqual(whole.body.cases.map((row) => row.id));
      }
  });

  it("gives each case its arrival, priors summary and key images, and sorts the queue time against the arrival", async () => {
    type Row = {
      id: string;
      receivedAt: string;
      priorsCount: number;
      lastPriorDate: string | null;
      keyImagesCount: number;
    };
    const rows = async (sort: string, order: string) =>
      (await page({ sort, order, limit: "50" })).body.cases as unknown as Row[];
    const arrived = await rows("receivedAt", "asc");
    const times = arrived.map((row) => Date.parse(row.receivedAt));
    expect(times.every((time) => Number.isFinite(time))).toBe(true);
    expect(new Set(times).size).toBeGreaterThan(1);
    expect(times).toEqual([...times].sort((a, b) => a - b));
    expect((await rows("waiting", "desc")).map((row) => row.id)).toEqual(
      arrived.map((row) => row.id),
    );
    for (const row of arrived) {
      expect(row.lastPriorDate === null).toBe(row.priorsCount === 0);
      expect(row.keyImagesCount).toBe(0);
    }
  });

  it("pages ten cases by default and counts every status with every page", async () => {
    const { body } = await page({});
    const all = Object.values(body.unfilteredTotals).reduce(
      (sum, value) => sum + value,
      0,
    );
    expect(body.cases.length).toBe(Math.min(10, all));
    expect(body.nextCursor === null).toBe(all <= 10);
    expect(body.totals).toEqual(body.unfilteredTotals);
    expect(body.datasetEpoch).toBeGreaterThanOrEqual(1);
  });

  it("filters by several statuses and by every word of the search, and counts the matches", async () => {
    const { body: everything } = await page({ limit: "50" });
    const target = everything.cases[0];
    const word = target.patientName.split(" ")[0];
    const { body: found } = await page({ q: ` ${word.toLowerCase()} ` });
    expect(found.cases.map((row) => row.id)).toContain(target.id);
    expect(
      found.cases.every((row) =>
        row.patientName.toLowerCase().includes(word.toLowerCase()),
      ),
    ).toBe(true);
    expect(Object.values(found.totals).reduce((a, b) => a + b, 0)).toBe(
      found.cases.length,
    );
    expect(found.unfilteredTotals).toEqual(everything.unfilteredTotals);
    const { body: none } = await page({ q: "100%_\\" });
    expect(none.cases).toEqual([]);
    const { body: two } = await page({
      status: ["draft", "unread"],
      limit: "50",
    });
    expect(two.cases.length).toBe(
      everything.unfilteredTotals.draft + everything.unfilteredTotals.unread,
    );
  });

  it("refuses a cursor of another sort, a forged cursor and a page above the limit", async () => {
    const { body } = await page({ sort: "patientName", limit: "1" });
    expect(body.nextCursor).not.toBeNull();
    expect(
      (await page({ sort: "studyDate", cursor: body.nextCursor as string }))
        .status,
    ).toBe(422);
    const forged = Buffer.from(
      JSON.stringify({
        sort: "ageYears",
        order: "desc",
        values: ["x", "2026", "y"],
      }),
    ).toString("base64url");
    expect((await page({ sort: "ageYears", cursor: forged })).status).toBe(422);
    expect((await page({ cursor: "%%%" })).status).toBe(422);
    expect((await page({ limit: "51" })).status).toBe(422);
  });
});
