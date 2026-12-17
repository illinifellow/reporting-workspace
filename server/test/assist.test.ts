/**
 * Language-model features, the voice log and the PDF on phantom data, with the deterministic fake
 * provider (and Gemini's REST shape against a stubbed `fetch`). Breaks if a generated Conclusion is
 * not saved as one new `conclusion` version replacing the old section, an answer with foreign
 * characters is stored, a review item that cannot be applied at exactly one place keeps Apply or a
 * real problem the model found is dropped instead of becoming a remark, the daily cap is not enforced, a voice replay doubles rows or exposes another user's log,
 * the voice planner lets through a step of a command it was not offered or with arguments that are
 * not an object, or the PDF stops rendering a draft or a signed report.
 */
import { hash } from "@node-rs/argon2";
import { eq } from "drizzle-orm";
import { conclusionEndpoint, reviewEndpoint } from "@/server/assist/routes";
import {
  findConclusion,
  reviewText,
  withConclusion,
} from "@/server/assist/sections";
import { filterReview, STRAY_CHECK_MODEL } from "@/server/assist/service";
import { straySuggestions } from "@/server/assist/stray";
import { sessionEndpoint } from "@/server/auth/routes";
import {
  casesEndpoint,
  signEndpoint,
  versionsEndpoint,
} from "@/server/cases/routes";
import { SERVER_CONFIG } from "@/server/config";
import type { Database } from "@/server/db";
import {
  cases,
  rateLimits,
  reportVersions,
  voiceUtterances,
} from "@/server/db/schema";
import { seedPhantomIfEmpty } from "@/server/demo/bootstrap";
import { setLlmProvider, type LlmProvider } from "@/server/llm";
import { fakeProvider } from "@/server/llm/fake";
import { geminiProvider } from "@/server/llm/gemini";
import { pdfEndpoint } from "@/server/pdf/routes";
import type { DocumentNode } from "@/server/report/document";
import {
  voicePlanEndpoint,
  voiceSessionEndpoint,
  voiceSessionsEndpoint,
  voiceStepEndpoint,
  voiceUtterancesEndpoint,
} from "@/server/voice/routes";
import {
  callEndpoint,
  sessionCookieFrom,
  useMemoryStorage,
  useTestDatabase,
} from "@/server/test/harness";

// The avatar library ships ES modules the server test project cannot load; the PDF gets a plain
// SVG portrait instead (the real one is drawn by the running app).
jest.mock("@/components/userpic/likeness", () => ({
  createLikeness: () => ({
    toString: () =>
      '<svg xmlns="http://www.w3.org/2000/svg" width="64" height="64"><circle cx="32" cy="32" r="32" fill="#7a5af8"/></svg>',
  }),
}));

let database: Database;
let cookie = "";

let worklist: string[] = [];

/** The worklist as first loaded: a stable order while saves move cases to the top. */
const caseIds = async (): Promise<string[]> => {
  if (!worklist.length) {
    const list = await callEndpoint(casesEndpoint, {
      method: "GET",
      url: "/api/cases",
      cookie,
    });
    worklist = (list.json as { cases: { id: string }[] }).cases.map(
      (row) => row.id,
    );
  }
  return worklist;
};

const post = (
  endpoint: typeof conclusionEndpoint,
  caseId: string,
  name: string,
  baseSeq: number,
) =>
  callEndpoint(endpoint, {
    method: "POST",
    url: `/api/cases/${caseId}/report/${name}`,
    query: { id: caseId },
    body: { baseSeq },
    cookie,
  });

const answering = (answer: unknown): LlmProvider => ({
  name: "fake",
  complete: async () => ({ answer, model: "stub" }),
});

beforeAll(async () => {
  useMemoryStorage();
  database = await useTestDatabase();
  await seedPhantomIfEmpty(database);
  process.env.AUTH_PASSWORD_HASH_RADIOLOGIST = await hash(
    "assist-fixture-pass",
    {
      memoryCost: 1024,
      timeCost: 1,
    },
  );
  cookie = sessionCookieFrom(
    await callEndpoint(sessionEndpoint, {
      method: "POST",
      url: "/api/session",
      body: { password: "assist-fixture-pass" },
    }),
  );
  setLlmProvider(fakeProvider);
});

afterAll(() => {
  setLlmProvider(null);
  delete process.env.AUTH_PASSWORD_HASH_RADIOLOGIST;
});

afterEach(async () => {
  await database.delete(rateLimits);
  setLlmProvider(fakeProvider);
});

describe("report sections", () => {
  const heading = (text: string) => ({
    type: "heading" as const,
    attrs: { level: 2 },
    content: [{ type: "text" as const, text }],
  });
  const paragraph = (text: string) => ({
    type: "paragraph" as const,
    content: [{ type: "text" as const, text }],
  });

  it("replaces the body of the last Conclusion and keeps sections after it", () => {
    const document: DocumentNode = {
      type: "doc",
      content: [
        heading("Findings"),
        paragraph("A."),
        heading("Conclusion"),
        paragraph("Old."),
        heading("Comparison"),
        paragraph("None."),
      ],
    };
    expect(findConclusion(document)).toEqual([2, 4]);
    const next = withConclusion(document, "New one.\n\nSecond.", "Conclusion");
    expect(next.content?.map((node) => node.type)).toEqual([
      "heading",
      "paragraph",
      "heading",
      "paragraph",
      "paragraph",
      "heading",
      "paragraph",
    ]);
  });

  it("appends a Conclusion section when the report has none", () => {
    const next = withConclusion(
      { type: "doc", content: [heading("Findings"), paragraph("A.")] },
      "New.",
      "Conclusion",
    );
    expect(next.content?.slice(-2)).toEqual([
      heading("Conclusion"),
      paragraph("New."),
    ]);
  });
});

describe("conclusion", () => {
  it("saves the generated Conclusion as a new conclusion version", async () => {
    const [caseId] = await caseIds();
    const answer = await post(conclusionEndpoint, caseId, "conclusion", 1);
    expect(answer.status).toBe(201);
    expect(answer.json).toMatchObject({
      version: { seq: 2, kind: "conclusion" },
      status: "draft",
      provider: "fake",
    });
    const [stored] = await database
      .select({ plainText: reportVersions.plainText })
      .from(reportVersions)
      .where(eq(reportVersions.seq, 2));
    expect(stored.plainText).toContain("Findings summarised:");
    expect(stored.plainText.match(/Conclusion/g)).toHaveLength(1);
  });

  it("answers 409 for a stale base and 423 for a signed report", async () => {
    const [caseId, other] = await caseIds();
    expect(
      (await post(conclusionEndpoint, caseId, "conclusion", 1)).status,
    ).toBe(409);
    const signed = await callEndpoint(signEndpoint, {
      method: "POST",
      url: `/api/cases/${other}/report/sign`,
      query: { id: other },
      body: { seq: 1, epoch: 1 },
      cookie,
    });
    expect(signed.status).toBe(200);
    expect(
      (await post(conclusionEndpoint, other, "conclusion", 2)).status,
    ).toBe(423);
  });

  it("refuses an answer with foreign characters with 502 and stores nothing", async () => {
    const [caseId] = await caseIds();
    setLlmProvider(
      answering({ conclusion: "Грыжа L4-L5 диска, без стеноза канала." }),
    );
    const answer = await post(conclusionEndpoint, caseId, "conclusion", 2);
    expect(answer.status).toBe(502);
    expect(answer.json).toMatchObject({ error: { code: "LLM_FAILED" } });
    const [row] = await database
      .select({ latestSeq: cases.latestSeq })
      .from(cases)
      .where(eq(cases.id, caseId));
    expect(row.latestSeq).toBe(2);
  });

  it("stops at the deployment's daily cap with 429 LLM_DAILY_CAP", async () => {
    const [, , caseId] = await caseIds();
    await database.insert(rateLimits).values({
      routeClass: "llmDaily",
      key: "all",
      windowStart: new Date(Math.floor(Date.now() / 86_400_000) * 86_400_000),
      count: SERVER_CONFIG.rateLimits.llmDaily.limit,
    });
    const answer = await post(reviewEndpoint, caseId, "review", 1);
    expect(answer.status).toBe(429);
    expect(answer.json).toMatchObject({ error: { code: "LLM_DAILY_CAP" } });
  });
});

describe("review", () => {
  it("answers with the fake provider's fix through the endpoint", async () => {
    const [, , caseId] = await caseIds();
    const answer = await post(reviewEndpoint, caseId, "review", 1);
    expect(answer.status).toBe(200);
    const { suggestions } = answer.json as {
      suggestions: { kind: string; replacement: string }[];
    };
    expect(suggestions).toHaveLength(1);
    expect(suggestions[0].kind).toBe("fix");
    expect(suggestions[0].replacement).toMatch(/\(reviewed\)$/);
  });

  // The report of the 17.12 incident: junk lines, a glued fragment, a side contradiction.
  const heading = (text: string): DocumentNode => ({
    type: "heading",
    attrs: { level: 2 },
    content: [{ type: "text", text }],
  });
  const paragraph = (text: string): DocumentNode => ({
    type: "paragraph",
    content: [{ type: "text", text }],
  });
  const document: DocumentNode = {
    type: "doc",
    content: [
      heading("Findings"),
      paragraph(
        "Right foraminal disc protrusion at L4-L5, scan of 2020.asdsad",
      ),
      paragraph("asd"),
      paragraph("asd"),
      paragraph("as"),
      paragraph("asd"),
      {
        type: "bulletList",
        content: [
          {
            type: "listItem",
            content: [paragraph("Mild dics bulge at L5-S1.")],
          },
        ],
      },
      heading("Conclusion"),
      paragraph("Left foraminal protrusion at L4-L5."),
    ],
  };
  const plainText = [
    "Findings",
    "Right foraminal disc protrusion at L4-L5, scan of 2020.asdsad",
    "asd",
    "asd",
    "as",
    "asd",
    "Mild dics bulge at L5-S1.",
    "Conclusion",
    "Left foraminal protrusion at L4-L5.",
  ].join("\n");

  it("marks headings and list items in the text the model reads", () => {
    expect(reviewText(document).split("\n")).toEqual([
      "## Findings",
      "Right foraminal disc protrusion at L4-L5, scan of 2020.asdsad",
      "asd",
      "asd",
      "as",
      "asd",
      "- Mild dics bulge at L5-S1.",
      "## Conclusion",
      "Left foraminal protrusion at L4-L5.",
    ]);
  });

  it("keeps a fix that applies at one place, even with a copied list marker", () => {
    expect(
      filterReview(
        [
          {
            kind: "fix",
            quote: "- Mild dics bulge",
            problem: "Typo.",
            replacement: "Mild disc bulge",
          },
        ],
        document,
        plainText,
      ),
    ).toEqual([
      {
        kind: "fix",
        quote: "Mild dics bulge",
        problem: "Typo.",
        replacement: "Mild disc bulge",
      },
    ]);
  });

  it("turns each copy of a repeated junk line into its own block deletion and keeps a unique one as a quote deletion", () => {
    const suggestions = filterReview(
      [
        { kind: "delete", quote: "asd", problem: "Junk.", replacement: "" },
        {
          kind: "delete",
          quote: "asdsad",
          problem: "Glued junk.",
          replacement: "",
        },
        { kind: "delete", quote: "as", problem: "Junk.", replacement: "" },
      ],
      document,
      plainText,
    );
    expect(
      suggestions.map(({ kind, quote, blockIndex }) => [
        kind,
        quote,
        blockIndex,
      ]),
    ).toEqual([
      ["delete", "asd", 2],
      ["delete", "asd", 3],
      ["delete", "asd", 5],
      ["delete", "asdsad", undefined],
      // "as" occurs inside other words: it cannot be deleted by quote, but its block is exactly it.
      ["delete", "as", 4],
    ]);
  });

  it("deletes only the later copy of a real sentence repeated in two paragraphs", () => {
    const sentence = "Mild disc desiccation at L4-L5.";
    const repeated: DocumentNode = {
      type: "doc",
      content: [
        heading("Findings"),
        paragraph(sentence),
        paragraph("Normal alignment."),
        paragraph(sentence),
      ],
    };
    const suggestions = filterReview(
      [
        {
          kind: "delete",
          quote: sentence,
          problem: "Repeated sentence.",
          replacement: "",
        },
      ],
      repeated,
      [sentence, "Normal alignment.", sentence].join("\n"),
    );
    expect(
      suggestions.map(({ kind, quote, blockIndex }) => [
        kind,
        quote,
        blockIndex,
      ]),
    ).toEqual([["delete", sentence, 3]]);
  });

  it("keeps problems that cannot be applied as remarks instead of dropping them", () => {
    const suggestions = filterReview(
      [
        {
          kind: "remark",
          quote: "Left foraminal protrusion",
          problem: "Conclusion says left, Findings say right at L4-L5.",
          replacement: "",
        },
        {
          kind: "remark",
          quote: "",
          problem: "The report has no History section.",
          replacement: "",
        },
        // A fix whose quote repeats: no single place, so a remark without a quote.
        {
          kind: "fix",
          quote: "L4-L5",
          problem: "Level unclear.",
          replacement: "L4-5",
        },
        // A fix whose quote is not in the report at all.
        {
          kind: "fix",
          quote: "not in the report",
          problem: "Typo.",
          replacement: "x",
        },
        // No kind: an empty replacement reads as a deletion; this one is unique.
        { quote: "2020.asdsad", problem: "Glued junk.", replacement: "2020." },
      ],
      document,
      plainText,
    );
    expect(suggestions).toEqual([
      {
        kind: "remark",
        quote: "Left foraminal protrusion",
        problem: "Conclusion says left, Findings say right at L4-L5.",
        replacement: "",
      },
      {
        kind: "remark",
        quote: "",
        problem: "The report has no History section.",
        replacement: "",
      },
      {
        kind: "remark",
        quote: "",
        problem: "Level unclear.",
        replacement: "L4-5",
      },
      { kind: "remark", quote: "", problem: "Typo.", replacement: "x" },
      {
        kind: "fix",
        quote: "2020.asdsad",
        problem: "Glued junk.",
        replacement: "2020.",
      },
    ]);
  });

  it("drops items without a problem sentence and exact repeats, and caps the count", () => {
    const fix = {
      kind: "fix",
      quote: "Mild dics bulge",
      problem: "Typo.",
      replacement: "Mild disc bulge",
    };
    expect(
      filterReview(
        [fix, fix, { ...fix, problem: "   " }, { quote: 1 }],
        document,
        plainText,
      ),
    ).toHaveLength(1);
    const many = Array.from({ length: 80 }, (_, index) => ({
      kind: "remark",
      quote: "",
      problem: `Remark ${index}.`,
      replacement: "",
    }));
    expect(filterReview(many, document, plainText)).toHaveLength(
      SERVER_CONFIG.llm.review.maxSuggestions,
    );
  });

  it("asks the strongest configured models with thinking and the review's own time limit", async () => {
    const [, , caseId] = await caseIds();
    let tuning: unknown = null;
    setLlmProvider({
      name: "fake",
      complete: async (request) => {
        tuning = request.tuning;
        return { answer: { suggestions: [] }, model: "stub" };
      },
    });
    await post(reviewEndpoint, caseId, "review", 1);
    const review = SERVER_CONFIG.llm.review;
    expect(tuning).toEqual({
      models: review.geminiModels,
      thinkingLevel: review.thinkingLevel,
      claudeModel: review.claudeModel,
      anthropicModel: review.anthropicModel,
      anthropicEffort: review.anthropicEffort,
      timeoutSeconds: review.timeoutSeconds,
    });
  });
});

describe("stray-text check", () => {
  const paragraph = (text: string): DocumentNode => ({
    type: "paragraph",
    content: [{ type: "text", text }],
  });
  const documentOf = (lines: string[]): DocumentNode => ({
    type: "doc",
    content: [
      {
        type: "heading",
        attrs: { level: 2 },
        content: [{ type: "text", text: "Findings" }],
      },
      ...lines.map(paragraph),
    ],
  });
  const plainOf = (lines: string[]) => ["Findings", ...lines].join("\n");

  // The 17.12 report: junk paragraphs in Findings that the panel did not show.
  it("deletes each junk paragraph and removes junk glued to a date", () => {
    const lines = [
      "Mild disc bulge at L4-L5 without stenosis.",
      "asasdasdasd",
      "asd",
      "as",
      "asd",
      "Prior study of 2020.asdsad",
    ];
    const document = documentOf(lines);
    const found = filterReview(
      straySuggestions(document, plainOf(lines)),
      document,
      plainOf(lines),
    );
    expect(
      found.map(({ kind, quote, replacement, blockIndex }) => [
        kind,
        quote,
        replacement,
        blockIndex,
      ]),
    ).toEqual([
      ["delete", "asasdasdasd", "", undefined],
      ["delete", "asd", "", 3],
      ["delete", "asd", "", 5],
      ["delete", "as", "", 4],
      ["fix", "2020.asdsad", "2020.", undefined],
    ]);
  });

  it("leaves medical wording, levels, units and abbreviations alone", () => {
    const lines = [
      "At L5-S1 there is a small left paracentral disc protrusion with mild facet arthropathy.",
      "The conus medullaris terminates at L1. No abnormal cord signal on STIR or T2.",
      "Vertebral body heights are maintained; a 5 mm hemangioma lies in L3.",
      "Flash fall glass salad has had a sad dash. Rhythm, lymph, myelopathy, mmHg, cm, mm.",
      "Mild bilateral neural foraminal narrowing, worse on the right.",
    ];
    expect(straySuggestions(documentOf(lines), plainOf(lines))).toEqual([]);
  });

  it("answers what it found even when the model fails", async () => {
    const [, , caseId] = await caseIds();
    const [row] = await database
      .select({ latestSeq: cases.latestSeq })
      .from(cases)
      .where(eq(cases.id, caseId));
    const [version] = await database
      .select({ document: reportVersions.document })
      .from(reportVersions)
      .where(eq(reportVersions.caseId, caseId))
      .orderBy(reportVersions.seq);
    const document = version.document as DocumentNode;
    const saved = await callEndpoint(versionsEndpoint, {
      method: "POST",
      url: `/api/cases/${caseId}/report/versions`,
      query: { id: caseId },
      body: {
        baseSeq: row.latestSeq,
        epoch: 1,
        document: {
          ...document,
          content: [...(document.content ?? []), paragraph("qwerty asdf")],
        },
      },
      headers: { "idempotency-key": "0193b8f0-0000-7000-8000-0000000d0001" },
      cookie,
    });
    expect(saved.status).toBe(201);
    setLlmProvider({
      name: "fake",
      complete: async () => {
        throw new Error("down");
      },
    });
    const answer = await post(
      reviewEndpoint,
      caseId,
      "review",
      row.latestSeq + 1,
    );
    expect(answer.status).toBe(200);
    expect(answer.json).toMatchObject({
      model: STRAY_CHECK_MODEL,
      suggestions: [{ kind: "delete", quote: "qwerty asdf" }],
    });
  });
});

describe("gemini provider", () => {
  it("sends the key in x-goog-api-key, asks for JSON and falls over to the next model on 404", async () => {
    const calls: {
      url: string;
      headers: Record<string, string>;
      body: { generationConfig: { responseMimeType: string } };
    }[] = [];
    const original = global.fetch;
    process.env.GEMINI_API_KEY = "test-key";
    global.fetch = (async (url: string, init: RequestInit) => {
      calls.push({
        url,
        headers: init.headers as Record<string, string>,
        body: JSON.parse(String(init.body)),
      });
      return calls.length === 1
        ? new Response("", { status: 404 })
        : Response.json({
            candidates: [
              { content: { parts: [{ text: '{"conclusion":"Fine."}' }] } },
            ],
          });
    }) as typeof fetch;
    try {
      const result = await geminiProvider.complete(
        {
          task: "conclusion",
          system: "s",
          user: "u",
          schema: { type: "object" },
        },
        AbortSignal.timeout(1000),
      );
      expect(result).toEqual({
        answer: { conclusion: "Fine." },
        model: SERVER_CONFIG.llm.gemini.models[1],
      });
      expect(calls[0].headers["x-goog-api-key"]).toBe("test-key");
      expect(calls[1].body.generationConfig.responseMimeType).toBe(
        "application/json",
      );
    } finally {
      global.fetch = original;
      delete process.env.GEMINI_API_KEY;
    }
  });
});

describe("voice log", () => {
  const sessionId = "0193b8f0-0000-7000-8000-00000000a001";
  const utterance = (seq: number, id: string, stepId: string) => ({
    session: {
      id: sessionId,
      caseId: null,
      title: "Morning",
      startedAt: "2026-12-16T08:00:00Z",
    },
    utterance: {
      id,
      seq,
      mode: "command",
      text: "open next case",
      confidence: 0.92,
      startedAt: "2026-12-16T08:00:01Z",
      endedAt: "2026-12-16T08:00:03Z",
    },
    steps: [
      {
        id: stepId,
        seq: 0,
        commandId: "worklist.openNext",
        args: {},
        label: "Opening case Tom Cruise",
        source: "fast",
        status: "pending",
      },
    ],
  });
  const send = (body: unknown) =>
    callEndpoint(voiceUtterancesEndpoint, {
      method: "POST",
      url: "/api/voice/utterances",
      body,
      cookie,
    });

  it("stores an utterance with its steps once, lists the session and pages its log", async () => {
    const first = utterance(
      0,
      "0193b8f0-0000-7000-8000-00000000b001",
      "0193b8f0-0000-7000-8000-00000000c001",
    );
    expect((await send(first)).json).toEqual({ created: true });
    expect((await send(first)).json).toEqual({ created: false });
    await send(
      utterance(
        1,
        "0193b8f0-0000-7000-8000-00000000b002",
        "0193b8f0-0000-7000-8000-00000000c002",
      ),
    );
    expect(await database.select().from(voiceUtterances)).toHaveLength(2);
    const list = await callEndpoint(voiceSessionsEndpoint, {
      method: "GET",
      url: "/api/voice/sessions",
      cookie,
    });
    expect((list.json as { sessions: unknown[] }).sessions).toHaveLength(1);
    const log = await callEndpoint(voiceSessionEndpoint, {
      method: "GET",
      url: `/api/voice/sessions/${sessionId}?before=1`,
      query: { id: sessionId, before: "1" },
      cookie,
    });
    expect(log.json).toMatchObject({
      utterances: [{ seq: 0, steps: [{ status: "pending" }] }],
      hasMore: false,
    });
  });

  // A long log is read in windows of at most `voice.pageSize` phrases, newest first, however many
  // the client asks for; earlier ones come with `before`.
  it("caps a log window at the page size and reads earlier windows with before", async () => {
    const { pageSize } = SERVER_CONFIG.voice;
    const start = 1000;
    const total = start + pageSize + 3;
    for (let seq = start; seq < total; seq += 1) {
      const tail = String(seq).padStart(4, "0");
      await send(
        utterance(
          seq,
          `0193b8f0-0000-7000-8000-00000001${tail}`,
          `0193b8f0-0000-7000-8000-00000002${tail}`,
        ),
      );
    }
    const latest = await callEndpoint(voiceSessionEndpoint, {
      method: "GET",
      url: `/api/voice/sessions/${sessionId}?limit=${total * 2}`,
      query: { id: sessionId, limit: String(total * 2) },
      cookie,
    });
    const window = latest.json as {
      utterances: { seq: number }[];
      hasMore: boolean;
    };
    expect(window.utterances).toHaveLength(pageSize);
    expect(window.utterances[0].seq).toBe(total - pageSize);
    expect(window.utterances.at(-1)?.seq).toBe(total - 1);
    expect(window.hasMore).toBe(true);
    const earlier = await callEndpoint(voiceSessionEndpoint, {
      method: "GET",
      url: `/api/voice/sessions/${sessionId}?before=${total - pageSize}`,
      query: { id: sessionId, before: String(total - pageSize) },
      cookie,
    });
    const before = (earlier.json as { utterances: { seq: number }[] })
      .utterances;
    expect(before.slice(-3).map((each) => each.seq)).toEqual([
      start,
      start + 1,
      start + 2,
    ]);
    expect(before.every((each) => each.seq < total - pageSize)).toBe(true);
  });

  it("stores a step of a command without arguments (JSON null) as an empty object", async () => {
    const body = utterance(
      2,
      "0193b8f0-0000-7000-8000-00000000b003",
      "0193b8f0-0000-7000-8000-00000000c003",
    );
    body.steps[0] = { ...body.steps[0], args: null as unknown as object };
    expect((await send(body)).status).toBe(201);
  });

  it("updates a step's state", async () => {
    const stepId = "0193b8f0-0000-7000-8000-00000000c001";
    const answer = await callEndpoint(voiceStepEndpoint, {
      method: "PATCH",
      url: `/api/voice/steps/${stepId}`,
      query: { id: stepId },
      body: {
        status: "failed",
        errorCode: "CASE_NOT_FOUND",
        finishedAt: "2026-12-16T08:00:04Z",
      },
      cookie,
    });
    expect(answer.status).toBe(200);
    expect(answer.json).toMatchObject({
      status: "failed",
      errorCode: "CASE_NOT_FOUND",
    });
  });

  it("answers 404 for an unknown step", async () => {
    const stepId = "0193b8f0-0000-7000-8000-00000000cfff";
    const answer = await callEndpoint(voiceStepEndpoint, {
      method: "PATCH",
      url: `/api/voice/steps/${stepId}`,
      query: { id: stepId },
      body: { status: "done" },
      cookie,
    });
    expect(answer.status).toBe(404);
  });
});

describe("pdf", () => {
  it("renders a draft and a report on hold", async () => {
    const [caseId, signedId] = await caseIds();
    for (const id of [caseId, signedId]) {
      const answer = await callEndpoint(pdfEndpoint, {
        method: "GET",
        url: `/api/cases/${id}/report/pdf`,
        query: { id },
        cookie,
      });
      expect(answer.status).toBe(200);
      expect(answer.headers["content-type"]).toBe("application/pdf");
      expect(answer.text.startsWith("%PDF")).toBe(true);
    }
  });
});

describe("voice planner", () => {
  const tools = [
    { id: "report.history", description: "Version history", args: null },
    { id: "report.pdf", description: "Download PDF", args: null },
    {
      id: "worklist.openCase",
      description: "Open a case of the worklist",
      args: {
        type: "object",
        properties: { caseId: { enum: ["case-a", "case-b"] } },
      },
    },
  ];
  const plan = (utterance: string) =>
    callEndpoint(voicePlanEndpoint, {
      method: "POST",
      url: "/api/voice/plan",
      body: { utterance, mode: "command", tools, context: {}, done: [] },
      cookie,
    });

  it("plans over the offered tools only, with real arguments", async () => {
    const answer = await plan("show me the version history");
    expect(answer.status).toBe(200);
    expect(answer.json).toMatchObject({
      steps: [{ commandId: "report.history", args: {} }],
      question: null,
    });
    expect((await plan("open the case please")).json).toMatchObject({
      steps: [{ commandId: "worklist.openCase", args: { caseId: "case-a" } }],
    });
  });

  it("drops steps of commands not offered or with arguments that are not an object", async () => {
    setLlmProvider(
      answering({
        steps: [
          { commandId: "report.sign", args: "{}" },
          { commandId: "report.pdf", args: "[1]" },
          { commandId: "report.history", args: "not json" },
          { commandId: "report.history", args: "{}" },
        ],
        question: {
          text: "Which case?",
          choices: [
            {
              label: "Case A",
              steps: [
                { commandId: "worklist.openCase", args: '{"caseId":"case-a"}' },
              ],
            },
            {
              label: "Nothing",
              steps: [{ commandId: "report.sign", args: "{}" }],
            },
          ],
        },
      }),
    );
    expect((await plan("do things")).json).toMatchObject({
      steps: [{ commandId: "report.history", args: {} }],
      question: {
        text: "Which case?",
        choices: [
          {
            label: "Case A",
            steps: [
              { commandId: "worklist.openCase", args: { caseId: "case-a" } },
            ],
          },
        ],
      },
    });
  });

  it("refuses a request without tools", async () => {
    const answer = await callEndpoint(voicePlanEndpoint, {
      method: "POST",
      url: "/api/voice/plan",
      body: {
        utterance: "x",
        mode: "command",
        tools: [],
        context: {},
        done: [],
      },
      cookie,
    });
    expect(answer.status).toBe(422);
  });
});
