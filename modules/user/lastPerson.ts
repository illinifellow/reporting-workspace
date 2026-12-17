/**
 * The last person known to have signed in on this browser, kept so a sign-in surface can say whose
 * session it renews even when the reader's profile could not be read (the session lapsed before it).
 * Kept in the workspace IndexedDB (`local` store, row `user.lastPerson`).
 */
import type { LoginUser } from "@/modules/login";
import { logger } from "@/modules/logger";
import { readLocalRow, writeLocalValue } from "@/modules/storage";

const STORAGE_KEY = "user.lastPerson";

/**
 * Remembers the person for the next sign-in surface. A refused write is logged; the cover then
 * falls back to the person of the store.
 *
 * @param person - The signed-in reader as the sign-in card draws them.
 * @returns Settles once the row is written or the failure logged.
 */
export const rememberPerson = (person: LoginUser): Promise<void> =>
  writeLocalValue(STORAGE_KEY, {
    displayName: person.displayName,
    avatarSeed: person.avatarSeed,
    showLikeness: person.showLikeness,
    tint: person.tint,
  }).catch((error: unknown) =>
    logger.error("user: the last person could not be stored", {}, error),
  );

/**
 * Checks a stored record.
 *
 * @param stored - The row's value.
 * @returns The person, or `undefined` when the record is unreadable.
 */
export const parseRememberedPerson = (
  stored: unknown,
): LoginUser | undefined => {
  if (
    !stored ||
    typeof stored !== "object" ||
    typeof (stored as LoginUser).displayName !== "string" ||
    typeof (stored as LoginUser).avatarSeed !== "string"
  )
    return undefined;
  const person = stored as Partial<LoginUser>;
  // A record kept before the form and tint were remembered shows the likeness on the accent disc.
  return {
    displayName: person.displayName as string,
    avatarSeed: person.avatarSeed as string,
    showLikeness: person.showLikeness ?? true,
    tint: typeof person.tint === "number" ? person.tint : 0,
  };
};

/**
 * @returns The last remembered person, or `undefined` when none is stored, the record is unreadable
 *   or IndexedDB refused the read (logged).
 */
export const readRememberedPerson = async (): Promise<
  LoginUser | undefined
> => {
  try {
    return parseRememberedPerson((await readLocalRow(STORAGE_KEY))?.value);
  } catch (error) {
    logger.error("user: the last person could not be read", {}, error);
    return undefined;
  }
};
