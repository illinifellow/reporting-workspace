/**
 * Phrases already carried out, so one phrase runs once: every window of the workspace on this
 * computer, a reload included, claims a phrase's id in the workspace IndexedDB (`local` store, one
 * row per id under `config.yaml` → `claims.prefix`, the `claims.keep` newest kept). A window carries
 * a phrase out only after claiming its id; a phrase whose id is already claimed — delivered again
 * by the recogniser, mirrored from another window, replayed after a reload — is dropped. The claim
 * is one IndexedDB transaction, so of two windows claiming one phrase at once exactly one wins.
 */
import { logger } from "@/modules/logger";
import { claimLocalKey, pruneLocalRows } from "@/modules/storage";
import { VOICE_CONFIG } from "@/modules/voice/config";

/** Ids this window claimed: the answer when IndexedDB is unavailable or refuses the claim. */
const memory: string[] = [];

/**
 * Claims a phrase for this window.
 *
 * @param id - The phrase's id (`voice/HEARD` → `id`).
 * @returns True when this window may carry it out; false when it was claimed before, here or in
 *   another window. When IndexedDB refuses the claim (logged), this window's own list decides.
 */
export const claimPhrase = async (id: string): Promise<boolean> => {
  if (memory.includes(id)) return false;
  memory.push(id);
  memory.splice(0, Math.max(0, memory.length - VOICE_CONFIG.claims.keep));
  try {
    const claimed = await claimLocalKey(
      `${VOICE_CONFIG.claims.prefix}${id}`,
      id,
    );
    if (claimed)
      await pruneLocalRows(VOICE_CONFIG.claims.prefix, {
        keep: VOICE_CONFIG.claims.keep,
      });
    return claimed;
  } catch (error) {
    logger.error("voice: the phrase claim could not be stored", { id }, error);
    return true;
  }
};
