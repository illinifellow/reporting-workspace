/**
 * Electronic signatures of reports: the HMAC over the signed facts, the public verification route
 * and the signer block of the PDF. Breaks if the same facts stop giving the same id, if a changed
 * document keeps a valid id, if the verification leaks patient data or accepts a forged or tampered
 * signature, or if the PDF drops the signing moment with its zone, the signature id or where to
 * verify it, or if the QR code stops encoding the public verification address.
 */
import { inflateSync } from "node:zlib";
import { hash } from "@node-rs/argon2";
import { and, eq } from "drizzle-orm";
import jsQR from "jsqr";
import { sessionEndpoint } from "@/server/auth/routes";
import { signEndpoint, versionsEndpoint } from "@/server/cases/routes";
import type { Database } from "@/server/db";
import { cases, patients, reportVersions, studies } from "@/server/db/schema";
import { seedPhantomIfEmpty } from "@/server/demo/bootstrap";
import { qrPath } from "@/server/pdf/qr";
import { renderReportPdf } from "@/server/pdf/service";
import { signatureEndpoint } from "@/server/signatures/routes";
import {
  computeSignatureMac,
  digestDocument,
  formatSignatureId,
  sealUnsignedVersions,
  SIGNATURE_ID_PATTERN,
  type SignaturePayload,
} from "@/server/signatures/service";
import {
  callEndpoint,
  sessionCookieFrom,
  TEST_ORIGIN,
  useMemoryStorage,
  useTestDatabase,
} from "@/server/test/harness";

const PASSWORD = "signature-fixture-pass";
/** A key of its own for the pure HMAC checks; the routes sign with the setup's `SIGNATURE_SECRET`. */
const SECRET = "signature-fixture-secret-0123456789abcdef";
let database: Database;
let cookie = "";
let caseId = "";
let userId = "";
let signedSeq = 0;
let signatureId = "";

const document = {
  type: "doc",
  content: [
    ["History", "Pain."],
    ["Findings", "Normal."],
    ["Conclusion", "Normal study."],
  ].flatMap(([title, text]) => [
    {
      type: "heading",
      attrs: { level: 2 },
      content: [{ type: "text", text: title }],
    },
    { type: "paragraph", content: [{ type: "text", text }] },
  ]),
};

const payload: SignaturePayload = {
  caseId: "case-1",
  seq: 4,
  documentDigest: digestDocument(document),
  signerId: "00000000-0000-4000-8000-000000000001",
  signerName: "John Doe, MD",
  signedAt: "2026-12-17T20:35:00.000Z",
};

const verify = (id: string) =>
  callEndpoint(signatureEndpoint, {
    method: "GET",
    url: `/api/signatures/${id}`,
    query: { id },
  });

/**
 * Text drawn on the pages of a PDF: every Flate stream inflated, the hex strings of its text
 * operators decoded (the base fonts draw one byte per character), one line per operator.
 */
const PUBLIC_BASE = "https://public.workspace.test";

/**
 * Text a phone reads from the QR code the PDF draws for `text`: the code's path rasterised at
 * 4 px per module with a 4-module quiet zone and decoded.
 */
const decodeQr = (text: string): string | undefined => {
  const { size, d } = qrPath(text);
  const scale = 4;
  const side = (size + 8) * scale;
  const pixels = new Uint8ClampedArray(side * side * 4).fill(255);
  for (const [, x, y, width] of d.matchAll(/M(\d+) (\d+)h(\d+)/g))
    for (let row = 0; row < scale; row += 1)
      for (let column = 0; column < Number(width) * scale; column += 1) {
        const offset =
          ((Number(y) + 4) * scale + row) * side +
          (Number(x) + 4) * scale +
          column;
        pixels.fill(0, offset * 4, offset * 4 + 3);
      }
  return jsQR(pixels, side, side)?.data;
};

const pdfText = (bytes: Buffer): string => {
  const raw = bytes.toString("latin1");
  const lines: string[] = [];
  for (const match of raw.matchAll(/stream\r?\n([\s\S]*?)endstream/g)) {
    let content: string;
    try {
      content = inflateSync(Buffer.from(match[1], "latin1")).toString("latin1");
    } catch {
      continue;
    }
    for (const operator of content.matchAll(
      /\[([^\]]*)\]\s*TJ|<([0-9a-fA-F]*)>\s*Tj/g,
    ))
      lines.push(
        [...(operator[1] ?? `<${operator[2]}>`).matchAll(/<([0-9a-fA-F]*)>/g)]
          .map(([, hex]) => Buffer.from(hex, "hex").toString("latin1"))
          .join(""),
      );
  }
  return lines.join("\n");
};

beforeAll(async () => {
  useMemoryStorage();
  database = await useTestDatabase();
  await seedPhantomIfEmpty(database);
  process.env.AUTH_PASSWORD_HASH_RADIOLOGIST = await hash(PASSWORD, {
    memoryCost: 1024,
    timeCost: 1,
  });
  cookie = sessionCookieFrom(
    await callEndpoint(sessionEndpoint, {
      method: "POST",
      url: "/api/session",
      body: { password: PASSWORD },
    }),
  );
  const [row] = await database
    .select({
      id: cases.id,
      latestSeq: cases.latestSeq,
      assigneeId: cases.assigneeId,
    })
    .from(cases)
    .limit(1);
  caseId = row.id;
  userId = row.assigneeId;
  const saved = await callEndpoint(versionsEndpoint, {
    method: "POST",
    url: `/api/cases/${caseId}/report/versions`,
    query: { id: caseId },
    body: { baseSeq: row.latestSeq, epoch: 1, document },
    cookie,
  });
  expect(saved.status).toBe(201);
  const signed = await callEndpoint(signEndpoint, {
    method: "POST",
    url: `/api/cases/${caseId}/report/sign`,
    query: { id: caseId },
    body: { epoch: 1, seq: row.latestSeq + 1 },
    cookie,
  });
  expect(signed.status).toBe(200);
  signedSeq = row.latestSeq + 2;
  const [version] = await database
    .select({ signatureId: reportVersions.signatureId })
    .from(reportVersions)
    .where(
      and(eq(reportVersions.caseId, caseId), eq(reportVersions.seq, signedSeq)),
    );
  signatureId = version.signatureId ?? "";
});

afterAll(() => {
  delete process.env.AUTH_PASSWORD_HASH_RADIOLOGIST;
});

describe("signature HMAC", () => {
  /** A signature id must be reproducible from the stored facts, or verification could never match. */
  it("gives the same id for the same facts, whatever the key order", () => {
    const reordered = Object.fromEntries(
      Object.entries(payload).reverse(),
    ) as unknown as SignaturePayload;
    expect(computeSignatureMac(reordered, SECRET)).toBe(
      computeSignatureMac(payload, SECRET),
    );
    expect(formatSignatureId(computeSignatureMac(payload, SECRET))).toMatch(
      SIGNATURE_ID_PATTERN,
    );
  });

  /** An edited document, another signer or another key must not keep the id. */
  it("changes when the document, the signer or the key changes", () => {
    const base = computeSignatureMac(payload, SECRET);
    const edited = {
      ...document,
      content: [
        ...document.content,
        { type: "paragraph", content: [{ type: "text", text: "Added." }] },
      ],
    };
    expect(
      computeSignatureMac(
        { ...payload, documentDigest: digestDocument(edited) },
        SECRET,
      ),
    ).not.toBe(base);
    expect(
      computeSignatureMac({ ...payload, signerName: "Jane Roe, MD" }, SECRET),
    ).not.toBe(base);
    expect(computeSignatureMac(payload, `${SECRET}x`)).not.toBe(base);
  });

  /** Without a key, signing must fail loudly instead of producing an unprovable id. */
  it("refuses to sign without a key", () => {
    const kept = process.env.SIGNATURE_SECRET;
    delete process.env.SIGNATURE_SECRET;
    try {
      expect(() => computeSignatureMac(payload)).toThrow("SIGNATURE_SECRET");
    } finally {
      process.env.SIGNATURE_SECRET = kept;
    }
  });
});

describe("verification route", () => {
  /** The printed id of a real sign verifies, with the signer and moment but no patient data. */
  it("answers valid with non-patient facts for a signed version", async () => {
    expect(signatureId).toMatch(SIGNATURE_ID_PATTERN);
    const answer = await verify(signatureId.toLowerCase());
    expect(answer.status).toBe(200);
    expect(answer.json).toMatchObject({
      valid: true,
      signerName: "John Doe, MD",
      seq: signedSeq,
      organization: expect.any(String),
    });
    const [patient] = await database
      .select({ name: patients.displayName })
      .from(patients)
      .innerJoin(studies, eq(studies.patientId, patients.id))
      .innerJoin(cases, eq(cases.targetStudyId, studies.id))
      .where(eq(cases.id, caseId));
    expect(JSON.stringify(answer.json)).not.toContain(patient.name);
    expect(JSON.stringify(answer.json)).not.toContain(caseId);
  });

  /** An unknown id, a malformed one, or a version whose document changed after signing fails. */
  it("answers invalid for an unknown id or a tampered document, 422 for a malformed id", async () => {
    expect((await verify("0000-0000-0000-0000")).json).toEqual({
      valid: false,
    });
    expect((await verify("not-an-id")).status).toBe(422);
    const where = and(
      eq(reportVersions.caseId, caseId),
      eq(reportVersions.seq, signedSeq),
    );
    const [version] = await database
      .select({ document: reportVersions.document })
      .from(reportVersions)
      .where(where);
    await database
      .update(reportVersions)
      .set({ document: { ...document, content: [] } })
      .where(where);
    expect((await verify(signatureId)).json).toEqual({ valid: false });
    await database
      .update(reportVersions)
      .set({ document: version.document })
      .where(where);
    expect((await verify(signatureId)).json).toMatchObject({ valid: true });
  });
});

describe("boot backfill of signatures", () => {
  /**
   * A version signed before signatures existed gets the id it would have got at signing (same
   * document, signer and moment), verifies, and a second run changes nothing.
   */
  it("seals a signed version stored without a signature, once", async () => {
    const where = and(
      eq(reportVersions.caseId, caseId),
      eq(reportVersions.seq, signedSeq),
    );
    await database
      .update(reportVersions)
      .set({ signatureId: null, signature: null })
      .where(where);
    expect((await verify(signatureId)).json).toEqual({ valid: false });
    expect(await sealUnsignedVersions(database)).toBeGreaterThanOrEqual(1);
    const [version] = await database
      .select({ signatureId: reportVersions.signatureId })
      .from(reportVersions)
      .where(where);
    expect(version.signatureId).toBe(signatureId);
    expect((await verify(signatureId)).json).toMatchObject({
      valid: true,
      signerName: "John Doe, MD",
      seq: signedSeq,
    });
    expect(await sealUnsignedVersions(database)).toBe(0);
  });
});

describe("PDF signer block", () => {
  /** The signed page proves who signed when: moment with zone, hold line, id, digest, where to verify. */
  it("prints the signing moment with its zone, the signature id, the digest and the verify address", async () => {
    const { bytes } = await renderReportPdf(
      database,
      { caseId, userId, origin: TEST_ORIGIN },
      new Date(),
    );
    const text = pdfText(bytes);
    expect(text).toContain("John Doe, MD");
    expect(text).toMatch(
      /Electronically signed \d{2} [A-Z][a-z]{2} \d{4}, \d{2}:\d{2} \S+/,
    );
    expect(text).toMatch(
      /May be reopened until \d{2} [A-Z][a-z]{2} \d{4}, \d{2}:\d{2} \S+/,
    );
    expect(text).toContain(`Signature ID: ${signatureId}`);
    expect(text).toContain(
      `Document digest: ${digestDocument(document).slice(0, 16)}`,
    );
    expect(text).toContain(`Verify at ${TEST_ORIGIN}/verify/${signatureId}`);
    expect(text).toContain("Scan to verify");
  });

  /**
   * Local runs and the public site share one database, so a PDF made anywhere must print and
   * encode the public verification address once `SIGNATURE_VERIFY_BASE_URL` is set.
   */
  it("prints the public verify address and encodes it in the QR code", async () => {
    process.env.SIGNATURE_VERIFY_BASE_URL = `${PUBLIC_BASE}/`;
    try {
      const { bytes } = await renderReportPdf(
        database,
        { caseId, userId, origin: TEST_ORIGIN },
        new Date(),
      );
      const url = `${PUBLIC_BASE}/verify/${signatureId}`;
      expect(pdfText(bytes)).toContain(`Verify at ${url}`);
      expect(decodeQr(url)).toBe(url);
    } finally {
      delete process.env.SIGNATURE_VERIFY_BASE_URL;
    }
  });
});
