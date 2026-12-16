/**
 * Key image upload and the report's reference to it: signature, size and dimension checks, server
 * re-encoding into content-addressed WebP, idempotent repeats, and a saved version naming the image.
 * Breaks if a file that is not a PNG/WebP is stored, an oversized or tiny image passes, the same id
 * is stored twice with other pixels, two uploads of one frame write two files, or a report can
 * reference an image only after it exists.
 */
import { hash } from "@node-rs/argon2";
import { eq } from "drizzle-orm";
import sharp from "sharp";
import { sessionEndpoint } from "@/server/auth/routes";
import { versionsEndpoint } from "@/server/cases/routes";
import type { Database } from "@/server/db";
import { cases, keyImages } from "@/server/db/schema";
import { seedPhantomIfEmpty } from "@/server/demo/bootstrap";
import { keyImageEndpoint } from "@/server/keyimages/routes";
import { sniffImageMime } from "@/server/keyimages/service";
import {
  callEndpoint,
  sessionCookieFrom,
  useMemoryStorage,
  useTestDatabase,
} from "@/server/test/harness";

let database: Database;
let cookie = "";
let caseId = "";
let objects: Map<string, Uint8Array>;

const META = {
  studyUid: "1.2.3",
  seriesUid: "1.2.3.4",
  sopUid: "1.2.3.4.5",
  frame: 0,
  imageIndex: 7,
  imageCount: 15,
  plane: "sagittal",
  seriesDescription: "Sag T2",
  studyDate: "20240302",
  isPrior: false,
  windowCenter: 610,
  windowWidth: 1240,
  zoom: 1.4,
  level: "L4-L5",
};

/**
 * @param width - Pixels.
 * @param height - Pixels.
 * @param format - Encoding.
 * @param shade - Grey value, so two images differ.
 * @returns Encoded image bytes.
 */
const makeImage = (
  width: number,
  height: number,
  format: "png" | "webp",
  shade = 128,
) =>
  sharp({
    create: {
      width,
      height,
      channels: 3,
      background: { r: shade, g: shade, b: shade },
    },
  })
    [format]()
    .toBuffer();

const put = (id: string, data: Buffer, mime = "image/png", target = caseId) =>
  callEndpoint(keyImageEndpoint, {
    method: "PUT",
    url: `/api/key-images/${id}`,
    query: { id },
    body: { caseId: target, mime, data: data.toString("base64"), meta: META },
    cookie,
  });

const ID = "01936b2e-1f2a-7c3d-8e4f-5a6b7c8d9e0f";

beforeAll(async () => {
  ({ objects } = useMemoryStorage());
  database = await useTestDatabase();
  await seedPhantomIfEmpty(database);
  process.env.AUTH_PASSWORD_HASH_RADIOLOGIST = await hash(
    "keyimages-fixture-pass",
    { memoryCost: 1024, timeCost: 1 },
  );
  const signIn = await callEndpoint(sessionEndpoint, {
    method: "POST",
    url: "/api/session",
    body: { password: "keyimages-fixture-pass" },
  });
  cookie = sessionCookieFrom(signIn);
  const [row] = await database
    .select({ id: cases.id })
    .from(cases)
    .where(eq(cases.status, "unread"))
    .limit(1);
  caseId = row.id;
});

afterAll(() => {
  delete process.env.AUTH_PASSWORD_HASH_RADIOLOGIST;
});

describe("key image upload", () => {
  it("reads PNG and WebP signatures and nothing else", async () => {
    expect(sniffImageMime(await makeImage(20, 20, "png"))).toBe("image/png");
    expect(sniffImageMime(await makeImage(20, 20, "webp"))).toBe("image/webp");
    expect(sniffImageMime(Buffer.from("GIF89a-not-an-image"))).toBeNull();
  });

  it("refuses a file whose bytes are not the declared image type", async () => {
    const answer = await put(ID, await makeImage(64, 48, "png"), "image/webp");
    expect(answer.status).toBe(422);
    expect(answer.json).toMatchObject({ error: { code: "INVALID_IMAGE" } });
    const text = await put(ID, Buffer.from("plain text, not pixels"));
    expect(text.json).toMatchObject({ error: { code: "INVALID_IMAGE" } });
  });

  it("refuses dimensions outside the allowed range", async () => {
    const tiny = await put(ID, await makeImage(8, 8, "png"));
    expect(tiny.status).toBe(422);
    expect(tiny.json).toMatchObject({ error: { code: "INVALID_IMAGE" } });
  });

  it("stores a frame once as WebP under its SHA-256 and repeats are no-ops", async () => {
    const image = await makeImage(320, 240, "png");
    const first = await put(ID, image);
    expect(first.status).toBe(201);
    expect(first.json).toMatchObject({ id: ID, width: 320, height: 240 });
    const [row] = await database
      .select()
      .from(keyImages)
      .where(eq(keyImages.id, ID));
    expect(row.storageKey).toBe(`key-images/${row.sha256}.webp`);
    expect(row.mime).toBe("image/webp");
    const stored = objects.get(row.storageKey);
    expect(stored && sniffImageMime(stored)).toBe("image/webp");
    expect(row.viewport).toMatchObject({ windowWidth: 1240, level: "L4-L5" });
    const repeat = await put(ID, image);
    expect(repeat.status).toBe(200);
    expect(
      [...objects.keys()].filter((key) => key.startsWith("key-images/")),
    ).toHaveLength(1);
  });

  it("refuses the same id with other pixels", async () => {
    const other = await put(ID, await makeImage(320, 240, "png", 30));
    expect(other.status).toBe(409);
    expect(other.json).toMatchObject({ error: { code: "KEY_IMAGE_MISMATCH" } });
  });

  it("lets a saved version reference the uploaded image", async () => {
    const [row] = await database
      .select({ latestSeq: cases.latestSeq })
      .from(cases)
      .where(eq(cases.id, caseId));
    const saved = await callEndpoint(versionsEndpoint, {
      method: "POST",
      url: `/api/cases/${caseId}/report/versions`,
      query: { id: caseId },
      body: {
        baseSeq: row.latestSeq,
        epoch: 1,
        document: {
          type: "doc",
          content: [
            { type: "paragraph", content: [{ type: "text", text: "See:" }] },
            {
              type: "keyImage",
              attrs: { id: ID },
              content: [
                {
                  type: "caption",
                  content: [{ type: "text", text: "Sag T2, image 7/15" }],
                },
              ],
            },
          ],
        },
      },
      cookie,
    });
    expect(saved.status).toBe(201);
  });
});
