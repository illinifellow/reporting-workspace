/**
 * What the viewer reads besides files: the DICOMweb study search (OHIF asks it before it opens a
 * study and leaves for "study not found" on an empty answer) and a case's level maps. Breaks if a
 * known study is not found, an unknown one is, the search stops accepting OHIF's paging parameters,
 * or the level maps of the case's series are missing or carry another case's.
 */
import { hash } from "@node-rs/argon2";
import { sessionEndpoint } from "@/server/auth/routes";
import { caseEndpoint, casesEndpoint } from "@/server/cases/routes";
import type { Database } from "@/server/db";
import { seedPhantomIfEmpty } from "@/server/demo/bootstrap";
import { dicomwebEndpoint, parseStudyUids } from "@/server/dicomweb/routes";
import { levelMapsEndpoint } from "@/server/levelmaps/routes";
import {
  callEndpoint,
  sessionCookieFrom,
  useMemoryStorage,
  useTestDatabase,
} from "@/server/test/harness";

let database: Database;
let cookie = "";
let caseId = "";
let targetUid = "";

beforeAll(async () => {
  useMemoryStorage();
  database = await useTestDatabase();
  await seedPhantomIfEmpty(database);
  process.env.AUTH_PASSWORD_HASH_RADIOLOGIST = await hash(
    "viewer-fixture-pass",
    {
      memoryCost: 1024,
      timeCost: 1,
    },
  );
  const signIn = await callEndpoint(sessionEndpoint, {
    method: "POST",
    url: "/api/session",
    body: { password: "viewer-fixture-pass" },
  });
  cookie = sessionCookieFrom(signIn);
  const list = await callEndpoint(casesEndpoint, {
    method: "GET",
    url: "/api/cases",
    cookie,
  });
  caseId = (list.json as { cases: { id: string }[] }).cases[0].id;
  const detail = await callEndpoint(caseEndpoint, {
    method: "GET",
    url: `/api/cases/${caseId}`,
    query: { id: caseId },
    cookie,
  });
  targetUid = (detail.json as { target: { studyInstanceUid: string } }).target
    .studyInstanceUid;
});

afterAll(() => {
  delete process.env.AUTH_PASSWORD_HASH_RADIOLOGIST;
});

const searchStudies = (query: Record<string, string>) =>
  callEndpoint(dicomwebEndpoint, {
    method: "GET",
    url: "/api/dicom-web/studies",
    query: { path: ["studies"], ...query },
    cookie,
  });

describe("DICOMweb study search", () => {
  it("finds a known study with the parameters OHIF sends", async () => {
    const response = await searchStudies({
      StudyInstanceUID: targetUid,
      limit: "101",
      offset: "0",
      fuzzymatching: "false",
      includefield: "00081030,00080060",
    });
    expect(response.status).toBe(200);
    expect(response.headers["content-type"]).toContain(
      "application/dicom+json",
    );
    const rows = JSON.parse(response.text) as Record<
      string,
      { Value: unknown[] }
    >[];
    expect(rows).toHaveLength(1);
    expect(rows[0]["0020000D"].Value).toEqual([targetUid]);
    expect(String(rows[0]["00080020"].Value[0])).toMatch(/^\d{8}$/);
  });

  it("answers an empty list for an unknown study and for a search without a UID", async () => {
    expect(
      JSON.parse((await searchStudies({ StudyInstanceUID: "9.9.9" })).text),
    ).toEqual([]);
    expect(JSON.parse((await searchStudies({})).text)).toEqual([]);
  });

  it("lists every study of a patient, as the study browser asks", async () => {
    const known = JSON.parse(
      (await searchStudies({ StudyInstanceUID: targetUid })).text,
    ) as Record<string, { Value: string[] }>[];
    const patientId = known[0]["00100020"].Value[0];
    const rows = JSON.parse(
      (await searchStudies({ "00100020": patientId })).text,
    ) as Record<string, { Value: string[] }>[];
    expect(rows.map((row) => row["0020000D"].Value[0])).toContain(targetUid);
    expect(rows.every((row) => row["00100020"].Value[0] === patientId)).toBe(
      true,
    );
    expect(
      JSON.parse((await searchStudies({ "00100020": "not-a-uuid" })).text),
    ).toEqual([]);
  });

  it("rejects parameters outside the QIDO search", async () => {
    expect((await searchStudies({ PatientName: "*" })).status).toBe(422);
  });

  it("splits a multi-UID search", () => {
    expect(parseStudyUids("1.2\\1.3,1.2")).toEqual(["1.2", "1.3"]);
    expect(parseStudyUids(undefined)).toEqual([]);
  });
});

describe("level maps of a case", () => {
  it("returns the labels of the case's own series", async () => {
    const response = await callEndpoint(levelMapsEndpoint, {
      method: "GET",
      url: `/api/cases/${caseId}/level-maps`,
      query: { id: caseId },
      cookie,
    });
    expect(response.status).toBe(200);
    const { levelMaps } = response.json as {
      levelMaps: { studyInstanceUid: string; labels: { kind: string }[] }[];
    };
    expect(levelMaps.length).toBeGreaterThan(0);
    expect(levelMaps.some((map) => map.studyInstanceUid === targetUid)).toBe(
      true,
    );
    expect(
      levelMaps.every((map) =>
        map.labels.some((label) => label.kind === "level"),
      ),
    ).toBe(true);
  });

  it("answers 404 for an unknown case", async () => {
    const unknown = "00000000-0000-7000-8000-000000000000";
    const response = await callEndpoint(levelMapsEndpoint, {
      method: "GET",
      url: `/api/cases/${unknown}/level-maps`,
      query: { id: unknown },
      cookie,
    });
    expect(response.status).toBe(404);
  });
});
