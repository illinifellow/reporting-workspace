/**
 * The seeded organization: the boot seed, the public logo route, the profile's read-only
 * organization and the report PDF header. Breaks if a second boot duplicates the organization or
 * touches storage, if the logo needs a session, if a missing logo file crashes the route instead
 * of a 404, if the profile API lets anyone change an organization, or if the PDF header loses the
 * organization's name, contacts or logo, or fails without a logo.
 */
import { inflateSync } from "node:zlib";
import { hash } from "@node-rs/argon2";
import { renderToBuffer } from "@react-pdf/renderer";
import { eq } from "drizzle-orm";
import { createElement, type ReactElement } from "react";
import sharp from "sharp";
import { sessionEndpoint } from "@/server/auth/routes";
import { SERVER_CONFIG } from "@/server/config";
import type { Database } from "@/server/db";
import { organizations, users } from "@/server/db/schema";
import { meEndpoint } from "@/server/me/routes";
import { organizationLogoEndpoint } from "@/server/organizations/routes";
import {
  ensureDefaultOrganization,
  organizationLogoKey,
  ORGANIZATION_LOGO_PREFIX,
} from "@/server/organizations/seed";
import { ReportPdf, type ReportPdfProps } from "@/server/pdf/document";
import type { ObjectStorage } from "@/server/storage";
import {
  callEndpoint,
  sessionCookieFrom,
  useMemoryStorage,
  useTestDatabase,
} from "@/server/test/harness";

const PASSWORD = "rad-fixture-pass";
const HASH_VARIABLE = "AUTH_PASSWORD_HASH_RADIOLOGIST";
let database: Database;
let storage: ObjectStorage;
let objects: Map<string, Uint8Array>;
let organizationId: string;

/**
 * A small PNG standing in for an organization logo.
 *
 * @returns PNG bytes of a 40 by 30 grey rectangle.
 */
const logoPng = () =>
  sharp({
    create: {
      width: 40,
      height: 30,
      channels: 3,
      background: { r: 120, g: 120, b: 120 },
    },
  })
    .png()
    .toBuffer();

beforeAll(async () => {
  ({ storage, objects } = useMemoryStorage());
  database = await useTestDatabase();
  process.env[HASH_VARIABLE] = await hash(PASSWORD, {
    memoryCost: 1024,
    timeCost: 1,
  });
});

afterAll(() => {
  delete process.env[HASH_VARIABLE];
});

describe("organization seed", () => {
  it("creates one organization with its logo key, never touches storage and puts every user into it", async () => {
    await database
      .insert(users)
      .values({ displayName: "Early User", handle: "early", avatarSeed: "e" });
    const puts = jest.spyOn(storage, "put");
    const lists = jest.spyOn(storage, "list");
    organizationId = await ensureDefaultOrganization(database);
    expect(await ensureDefaultOrganization(database)).toBe(organizationId);
    const rows = await database.select().from(organizations);
    expect(rows).toEqual([
      expect.objectContaining({
        id: organizationId,
        name: SERVER_CONFIG.organization.name,
        logoKey: `${ORGANIZATION_LOGO_PREFIX}/${organizationId}.png`,
        logoUrl: `/api/organizations/${organizationId}/logo`,
      }),
    ]);
    expect(puts).not.toHaveBeenCalled();
    expect(lists).not.toHaveBeenCalled();
    expect(objects.size).toBe(0);
    expect(
      (await database.select().from(users)).map((user) => user.organizationId),
    ).toEqual([organizationId]);
  });
});

describe("public logo route", () => {
  const requestLogo = () =>
    callEndpoint(organizationLogoEndpoint, {
      method: "GET",
      url: `/api/organizations/${organizationId}/logo`,
      query: { id: organizationId },
      sameOrigin: false,
    });

  it("answers 404 while storage holds no logo file", async () => {
    expect((await requestLogo()).status).toBe(404);
  });

  it("serves the logo from storage without a session, cacheable", async () => {
    expect(organizationLogoKey(organizationId)).toBe(
      `${ORGANIZATION_LOGO_PREFIX}/${organizationId}.png`,
    );
    await storage.put(
      organizationLogoKey(organizationId),
      new Uint8Array(await logoPng()),
      "image/png",
    );
    const answer = await requestLogo();
    expect(answer.status).toBe(200);
    expect(answer.headers["content-type"]).toBe("image/png");
    expect(String(answer.headers["cache-control"])).toMatch(/^public/);
  });

  it("answers 404 for an unknown organization", async () => {
    const id = "00000000-0000-4000-8000-000000000000";
    const answer = await callEndpoint(organizationLogoEndpoint, {
      method: "GET",
      url: `/api/organizations/${id}/logo`,
      query: { id },
      sameOrigin: false,
    });
    expect(answer.status).toBe(404);
  });
});

describe("profile organization", () => {
  let cookie: string;

  beforeAll(async () => {
    cookie = sessionCookieFrom(
      await callEndpoint(sessionEndpoint, {
        method: "POST",
        url: "/api/session",
        body: { password: PASSWORD },
        headers: { "x-forwarded-for": "198.51.100.11" },
      }),
    );
  });

  const readMe = async () =>
    (
      await callEndpoint(meEndpoint, {
        method: "GET",
        url: "/api/me",
        cookie,
      })
    ).json as { user: { id: string; organization: { id: string } | null } };

  it("puts the default user into the organization and returns its summary", async () => {
    expect((await readMe()).user.organization).toEqual({
      id: organizationId,
      name: SERVER_CONFIG.organization.name,
      address: SERVER_CONFIG.organization.address,
      email: SERVER_CONFIG.organization.email,
      logoUrl: `/api/organizations/${organizationId}/logo`,
    });
  });

  /** Nobody changes an organization or a membership from the API, whatever the role. */
  it("refuses any organization field in a profile update", async () => {
    const [other] = await database
      .insert(organizations)
      .values({ name: "Other", address: "Elsewhere", email: "o@example.org" })
      .returning({ id: organizations.id });
    for (const body of [
      { organizationId: other.id },
      { organization_id: other.id },
      { organization: { id: other.id, name: "Other" } },
      { title: "MD", organizationId: other.id },
    ]) {
      const answer = await callEndpoint(meEndpoint, {
        method: "PATCH",
        url: "/api/me",
        body,
        cookie,
        headers: { "idempotency-key": crypto.randomUUID() },
      });
      expect(answer.status).toBe(422);
    }
    const me = await readMe();
    expect(me.user.organization?.id).toBe(organizationId);
    const [row] = await database
      .select({ organizationId: users.organizationId })
      .from(users)
      .where(eq(users.id, me.user.id));
    expect(row.organizationId).toBe(organizationId);
  });
});

/**
 * Text drawn on a PDF: every content stream inflated, its hex strings decoded and joined.
 *
 * @param bytes - The PDF.
 * @returns The drawn text, without spacing between runs.
 */
const drawnText = (bytes: Buffer): string => {
  const raw = bytes.toString("latin1");
  const texts: string[] = [];
  for (const match of raw.matchAll(/stream\r?\n([\s\S]*?)endstream/g)) {
    let content: string;
    try {
      content = inflateSync(Buffer.from(match[1], "latin1")).toString("latin1");
    } catch {
      continue;
    }
    for (const hex of content.matchAll(/<([0-9a-fA-F]+)>/g))
      texts.push(Buffer.from(hex[1], "hex").toString("latin1"));
  }
  return texts.join("");
};

describe("PDF header", () => {
  const props = (
    organization: ReportPdfProps["organization"],
  ): ReportPdfProps => ({
    variant: "draft",
    reportDate: "17 Dec 2026",
    studyTitle: "MRI Lumbar Spine",
    patient: { name: "Test Patient", birthDate: "1 Jan 1970", sex: "Male" },
    study: { date: "17 Dec 2026", description: "MRI", accession: "A1" },
    document: { type: "doc", content: [] },
    images: {},
    signer: null,
    signedLines: [],
    signature: null,
    footerNote: "Draft.",
    organization,
  });
  const render = (organization: ReportPdfProps["organization"]) =>
    renderToBuffer(
      createElement(ReportPdf, props(organization)) as ReactElement<never>,
    );

  it("prints the organization's logo, name, address and email", async () => {
    const logo = await logoPng();
    const bytes = await render({
      name: "Hospital Name",
      address: "100 Main Street, Springfield",
      email: "reports@hospital.example",
      logo,
    });
    const text = drawnText(bytes);
    expect(text).toContain("Hospital Name");
    expect(text).toContain("100 Main Street, Springfield");
    expect(text).toContain("reports@hospital.example");
    expect(text).not.toContain("Your logo here");
    expect(bytes.toString("latin1")).toMatch(/\/Subtype \/Image/);
  });

  it("prints the header without a logo when its file is missing", async () => {
    const bytes = await render({
      name: "Hospital Name",
      address: "100 Main Street, Springfield",
      email: "reports@hospital.example",
      logo: null,
    });
    const text = drawnText(bytes);
    expect(text).toContain("Hospital Name");
    expect(text).not.toContain("Your logo here");
    expect(bytes.toString("latin1")).not.toMatch(/\/Subtype \/Image/);
  });

  it("keeps the logo placeholder without an organization", async () => {
    const text = drawnText(await render(null));
    expect(text).toContain("Your logo here");
    expect(text).not.toContain("Hospital Name");
  });
});
