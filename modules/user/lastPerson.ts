/**
 * The last person known to have signed in on this browser, kept so a sign-in surface can say whose
 * session it renews even when the reader's profile could not be read (the session lapsed before it).
 */
import type { LoginUser } from "@/modules/login";

const STORAGE_KEY = "lastPerson";

/**
 * Remembers the person for the next sign-in surface.
 *
 * @param person - The signed-in reader as the sign-in card draws them.
 */
export const rememberPerson = (person: LoginUser) => {
  window.localStorage.setItem(
    STORAGE_KEY,
    JSON.stringify({
      displayName: person.displayName,
      avatarSeed: person.avatarSeed,
      showLikeness: person.showLikeness,
      tint: person.tint,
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
  } catch {
    return undefined;
  }
};
