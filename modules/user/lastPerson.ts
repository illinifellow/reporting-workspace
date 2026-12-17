/**
 * The last person known to have signed in on this browser, kept so a sign-in surface can say whose
 * session it renews even when the reader's profile could not be read (the session lapsed before it).
 */
import type { LoginUser } from "@/modules/login";

const STORAGE_KEY = "lastPerson";

/**
 * Remembers the person for the next sign-in surface.
 *
 * @param person - The name and portrait seed of the signed-in reader.
 */
export const rememberPerson = (person: LoginUser) => {
  window.localStorage.setItem(
    STORAGE_KEY,
    JSON.stringify({
      displayName: person.displayName,
      avatarSeed: person.avatarSeed,
    }),
  );
};

/**
 * @returns The last remembered person, or `undefined` when none is stored or the stored record is
 * unreadable.
 */
export const readRememberedPerson = (): LoginUser | undefined => {
  try {
    const stored: unknown = JSON.parse(
      window.localStorage.getItem(STORAGE_KEY) ?? "null",
    );
    return stored &&
      typeof stored === "object" &&
      typeof (stored as LoginUser).displayName === "string" &&
      typeof (stored as LoginUser).avatarSeed === "string"
      ? (stored as LoginUser)
      : undefined;
  } catch {
    return undefined;
  }
};
