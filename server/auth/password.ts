/**
 * Password check: which role a password opens.
 *
 * One argon2id hash per role lives in the environment (`AUTH_PASSWORD_HASH_RADIOLOGIST`,
 * `AUTH_PASSWORD_HASH_TESTER`, `AUTH_PASSWORD_HASH_ADMIN`); no password or hash is ever stored in the
 * database or the repository. A sign-in verifies the password against EVERY configured hash, never
 * stopping at the first match, so the time taken does not reveal which role (if any) matched.
 */
import { verify } from "@node-rs/argon2";
import { ERROR_CODES } from "@/modules/error/codes";
import { ROLES, type Role } from "@/server/config";
import { ApiError } from "@/server/http/errors";

/**
 * Environment variable holding a role's hash.
 *
 * @param role - Role.
 * @returns E.g. `AUTH_PASSWORD_HASH_RADIOLOGIST`.
 */
export const passwordHashVariable = (role: Role): string =>
  `AUTH_PASSWORD_HASH_${role.toUpperCase()}`;

/**
 * Configured hashes by role.
 *
 * @param environment - Variables to read (defaults to `process.env`).
 * @returns Pairs of role and hash for every role with a non-empty variable.
 */
export const configuredPasswordHashes = (
  environment: Readonly<Record<string, string | undefined>> = process.env,
): { role: Role; hash: string }[] =>
  ROLES.flatMap((role) => {
    const hash = environment[passwordHashVariable(role)]?.trim();
    return hash ? [{ role, hash }] : [];
  });

/**
 * Resolves the role a password opens.
 *
 * @param password - The password typed at sign-in.
 * @param environment - Variables to read (defaults to `process.env`).
 * @returns The matching role (the first in `ROLES` order if two hashes match), or `null`.
 * @throws ApiError 503 AUTH_NOT_CONFIGURED when no hash is configured.
 */
export const resolvePasswordRole = async (
  password: string,
  environment: Readonly<Record<string, string | undefined>> = process.env,
): Promise<Role | null> => {
  const hashes = configuredPasswordHashes(environment);
  if (hashes.length === 0)
    throw new ApiError(
      503,
      ERROR_CODES.AUTH_NOT_CONFIGURED,
      "No password hash is configured",
    );
  const matches = await Promise.all(
    hashes.map(({ hash }) => verify(hash, password).catch(() => false)),
  );
  return hashes.find((_entry, index) => matches[index])?.role ?? null;
};
