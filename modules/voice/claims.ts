/**
 * Phrases already carried out, so one phrase runs once: every window of the workspace on this
 * computer, a reload included, reads and writes the same list (`localStorage`, key and length in
 * `config.yaml` → `claims`). A window carries a phrase out only after claiming its id here; a
 * phrase whose id is already claimed — delivered again by the recogniser, mirrored from another
 * window, replayed after a reload — is dropped.
 */
import { VOICE_CONFIG } from "@/modules/voice/config";

/** Claims of this window when the browser keeps no storage (tests, private modes). */
const memory: string[] = [];

/**
 * @returns The claimed ids, oldest first.
 */
const readClaims = (): string[] => {
  try {
    const raw = globalThis.localStorage?.getItem(VOICE_CONFIG.claims.key);
    const parsed: unknown = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed)
      ? parsed.filter((id): id is string => typeof id === "string")
      : [];
  } catch {
    return [...memory];
  }
};

/**
 * Claims a phrase for this window.
 *
 * @param id - The phrase's id (`voice/HEARD` → `id`).
 * @returns True when this window may carry it out; false when it was claimed before, here or in
 *   another window.
 */
export const claimPhrase = (id: string): boolean => {
  const claims = readClaims();
  if (claims.includes(id) || memory.includes(id)) return false;
  const next = [...claims, id].slice(-VOICE_CONFIG.claims.keep);
  memory.push(id);
  memory.splice(0, Math.max(0, memory.length - VOICE_CONFIG.claims.keep));
  try {
    globalThis.localStorage?.setItem(
      VOICE_CONFIG.claims.key,
      JSON.stringify(next),
    );
  } catch {
    // Storage full or refused: this window's own list still keeps the phrase from running twice.
  }
  return true;
};
