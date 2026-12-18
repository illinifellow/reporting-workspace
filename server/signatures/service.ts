/**
 * Electronic signatures of reports: proof that a version was signed by a given user at a given moment
 * and has not changed since.
 *
 * On sign the server computes an HMAC-SHA256, keyed by `SIGNATURE_SECRET`, over a canonical payload:
 * case id, version seq, SHA-256 of the canonical document JSON, signer id, signer name with title
 * and the signing moment. The payload and the HMAC's short form (the signature id, 16 hex digits in
 * four groups) are stored on the signed version. Verification finds the version by id, recomputes the
 * document digest from the stored document and the HMAC from the stored payload, and accepts only
 * when both match. Without the secret nobody can make an id that verifies, and a changed document
 * or payload no longer matches its id.
 */
import { createHash, createHmac, timingSafeEqual } from "node:crypto";
import { and, asc, eq, isNull } from "drizzle-orm";
import type { Database } from "@/server/db";
import {
  cases,
  organizations,
  reportVersions,
  users,
} from "@/server/db/schema";
import { formatSignerName } from "@/server/pdf/signer";
import { canonicalJson } from "@/server/report/document";

/** Environment variable holding the HMAC key. */
export const SIGNATURE_SECRET_VARIABLE = "SIGNATURE_SECRET";

/** Shortest accepted key, in characters. */
const MIN_SECRET_LENGTH = 32;

/** Hex digits of the HMAC kept in the signature id. */
const SIGNATURE_ID_DIGITS = 16;

/** Shape of a signature id: four groups of four upper-case hex digits. */
export const SIGNATURE_ID_PATTERN = /^[0-9A-F]{4}(-[0-9A-F]{4}){3}$/;

/** What the HMAC is computed over; stored on the signed version as is. */
export interface SignaturePayload {
  caseId: string;
  seq: number;
  /** SHA-256 (hex) of the canonical JSON of the signed document. */
  documentDigest: string;
  signerId: string;
  /** Name with title as printed under the signature ("John Doe, MD"). */
  signerName: string;
  /** ISO-8601 moment of signing. */
  signedAt: string;
}

/** A computed signature. */
export interface Signature {
  /** Short form of the HMAC, `XXXX-XXXX-XXXX-XXXX`. */
  id: string;
  payload: SignaturePayload;
}

/**
 * Reads the HMAC key.
 *
 * @returns The key.
 * @throws Error when `SIGNATURE_SECRET` is unset or shorter than 32 characters.
 */
const readSecret = (): string => {
  const secret = process.env[SIGNATURE_SECRET_VARIABLE] ?? "";
  if (secret.length < MIN_SECRET_LENGTH)
    throw new Error(
      `${SIGNATURE_SECRET_VARIABLE} must hold at least ${MIN_SECRET_LENGTH} characters to sign reports; received ${secret ? `${secret.length} characters` : "nothing"}`,
    );
  return secret;
};

/**
 * SHA-256 of a document's canonical JSON, so key order does not change it.
 *
 * @param document - The report document.
 * @returns Hex digest.
 */
export const digestDocument = (document: unknown): string =>
  createHash("sha256").update(canonicalJson(document)).digest("hex");

/**
 * HMAC-SHA256 of a payload's canonical JSON.
 *
 * @param payload - The signed facts.
 * @param secret - The key; `SIGNATURE_SECRET` when omitted.
 * @returns Hex HMAC.
 * @throws Error when the key is missing or short (see {@link readSecret}).
 */
export const computeSignatureMac = (
  payload: SignaturePayload,
  secret = readSecret(),
): string =>
  createHmac("sha256", secret).update(canonicalJson(payload)).digest("hex");

/**
 * Cuts an HMAC to the printed signature id.
 *
 * @param mac - Hex HMAC.
 * @returns `XXXX-XXXX-XXXX-XXXX`, upper case.
 */
export const formatSignatureId = (mac: string): string =>
  (mac.slice(0, SIGNATURE_ID_DIGITS).toUpperCase().match(/.{4}/g) ?? []).join(
    "-",
  );

/**
 * Builds and signs the payload of a version being signed.
 *
 * @param database - Database or the sign transaction.
 * @param input - Case, the signed version's seq, its document, the signer and the moment.
 * @returns The signature id and payload.
 * @throws Error when the signer row is missing or the key is missing or short.
 */
export const signVersion = async (
  database: Database,
  input: {
    caseId: string;
    seq: number;
    document: unknown;
    userId: string;
    signedAt: Date;
  },
): Promise<Signature> => {
  const [signer] = await database
    .select({ displayName: users.displayName, title: users.title })
    .from(users)
    .where(eq(users.id, input.userId));
  if (!signer)
    throw new Error(`Signer ${input.userId} not found while signing a report`);
  const payload: SignaturePayload = {
    caseId: input.caseId,
    seq: input.seq,
    documentDigest: digestDocument(input.document),
    signerId: input.userId,
    signerName: formatSignerName(signer.displayName, signer.title),
    signedAt: input.signedAt.toISOString(),
  };
  return {
    id: formatSignatureId(computeSignatureMac(payload)),
    payload,
  };
};

/**
 * Seals every signed version stored without a signature (signed before signatures existed), the way
 * {@link signVersion} seals a new one: the version's own document, its author as the signer (the
 * case's assignee when the author is missing) and its creation moment as the signing moment. Each
 * version is updated only while its `signature_id` is still empty, so a second run, or two processes
 * at once, change nothing.
 *
 * @param database - An open database.
 * @returns How many versions were sealed.
 * @throws Error when the key is missing or short, or a signer row is missing.
 */
export const sealUnsignedVersions = async (
  database: Database,
): Promise<number> => {
  const rows = await database
    .select({
      id: reportVersions.id,
      caseId: reportVersions.caseId,
      seq: reportVersions.seq,
      document: reportVersions.document,
      authorId: reportVersions.authorId,
      assigneeId: cases.assigneeId,
      createdAt: reportVersions.createdAt,
    })
    .from(reportVersions)
    .innerJoin(cases, eq(cases.id, reportVersions.caseId))
    .where(
      and(
        eq(reportVersions.kind, "signed"),
        isNull(reportVersions.signatureId),
      ),
    )
    .orderBy(asc(reportVersions.createdAt));
  let sealed = 0;
  for (const row of rows) {
    const signature = await signVersion(database, {
      caseId: row.caseId,
      seq: row.seq,
      document: row.document,
      userId: row.authorId ?? row.assigneeId,
      signedAt: row.createdAt,
    });
    const updated = await database
      .update(reportVersions)
      .set({ signatureId: signature.id, signature: signature.payload })
      .where(
        and(eq(reportVersions.id, row.id), isNull(reportVersions.signatureId)),
      )
      .returning({ id: reportVersions.id });
    sealed += updated.length;
  }
  return sealed;
};

/** The public answer of a verification: no patient data. */
export type SignatureVerdict =
  | {
      valid: true;
      signerName: string;
      signedAt: string;
      organization: string | null;
      seq: number;
      /** First 16 hex digits of the signed document digest, as the PDF prints them. */
      digest: string;
    }
  | { valid: false };

/**
 * Verifies a signature id against the stored version.
 *
 * @param database - Database.
 * @param id - Signature id as printed (case and dashes as in `XXXX-XXXX-XXXX-XXXX`).
 * @returns `valid: true` with the non-patient facts when the id is known, the stored document still
 *   hashes to the signed digest and the HMAC of the stored payload yields the id; `valid: false`
 *   otherwise.
 * @throws Error when the key is missing or short.
 */
export const verifySignature = async (
  database: Database,
  id: string,
): Promise<SignatureVerdict> => {
  const [row] = await database
    .select({
      document: reportVersions.document,
      signature: reportVersions.signature,
      caseId: reportVersions.caseId,
      seq: reportVersions.seq,
      organization: organizations.name,
    })
    .from(reportVersions)
    .leftJoin(users, eq(users.id, reportVersions.authorId))
    .leftJoin(organizations, eq(organizations.id, users.organizationId))
    .where(eq(reportVersions.signatureId, id));
  const payload = row?.signature as SignaturePayload | null | undefined;
  if (!row || !payload) return { valid: false };
  const expected = Buffer.from(formatSignatureId(computeSignatureMac(payload)));
  const given = Buffer.from(id);
  const valid =
    payload.caseId === row.caseId &&
    payload.seq === row.seq &&
    payload.documentDigest === digestDocument(row.document) &&
    expected.length === given.length &&
    timingSafeEqual(expected, given);
  return valid
    ? {
        valid: true,
        signerName: payload.signerName,
        signedAt: payload.signedAt,
        organization: row.organization ?? null,
        seq: payload.seq,
        digest: payload.documentDigest.slice(0, 16),
      }
    : { valid: false };
};
