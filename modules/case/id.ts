/**
 * @file case/id — the one definition of a case id: a short token like an Instagram post code
 * (`Bx7kQ2mZpLw`), its alphabet and length from `config.yaml`. The client checks the shape before any
 * request, so an address cut short or mistyped is known to name no case without asking the server;
 * the server validates and generates ids with the same rules.
 */
import { CASE_CONFIG } from "@/modules/case/config";

const { idAlphabet: ALPHABET, idLength: LENGTH } = CASE_CONFIG;

/** Length of a case id in characters (also the width of every column holding one). */
export const CASE_ID_LENGTH = LENGTH;

/** A case id: exactly {@link CASE_ID_LENGTH} characters of the configured alphabet, case-sensitive. */
export const CASE_ID_PATTERN = new RegExp(
  `^[${ALPHABET.replace(/[\\\]^-]/g, "\\$&")}]{${LENGTH}}$`,
);

/** Bytes at or above this value are skipped, so every character of the alphabet is equally likely. */
const UNBIASED_LIMIT = 256 - (256 % ALPHABET.length);

/**
 * @param id - Text taken from an address or a command.
 * @returns `true` when it has the shape of a case id; says nothing about whether the case exists.
 */
export const isCaseId = (id: string): boolean => CASE_ID_PATTERN.test(id);

/**
 * Builds a case id from bytes by rejection sampling: each byte below the unbiased limit picks one
 * character, the rest are skipped.
 *
 * @param bytes - Random or digest bytes; about 5 % more than {@link CASE_ID_LENGTH} are consumed on
 *   average.
 * @returns A case id.
 * @throws Error when the bytes run out before the id is complete (pass more bytes).
 */
export const caseIdFromBytes = (bytes: Uint8Array): string => {
  let id = "";
  for (const byte of bytes) {
    if (byte >= UNBIASED_LIMIT) continue;
    id += ALPHABET[byte % ALPHABET.length];
    if (id.length === LENGTH) return id;
  }
  throw new Error(
    `caseIdFromBytes: ${bytes.length} bytes gave ${id.length} of ${LENGTH} characters`,
  );
};

/**
 * Generates a random case id from the platform's cryptographic generator (Web Crypto, present in
 * Node and browsers). Uniqueness is the `cases` primary key's job: a caller inserting a new case
 * retries with a fresh id on a unique violation.
 *
 * @returns A new case id.
 */
export const randomCaseId = (): string =>
  caseIdFromBytes(crypto.getRandomValues(new Uint8Array(LENGTH * 2)));

/**
 * Whether a failed read of a case means the address names no case of the reader's.
 *
 * @param status - The HTTP status of the answer, `0` when there was none.
 * @returns `true` for 404 (absent), 403 (someone else's) and 422 (an id the server refuses);
 *   `false` for every other failure, which is a fault worth retrying rather than a missing case.
 */
export const isMissingCaseStatus = (status: number): boolean =>
  status === 404 || status === 403 || status === 422;
