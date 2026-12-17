/**
 * Groups report versions into editing sessions, as Google Docs groups its history: consecutive saves
 * (`edit`) with less than the configured gap between them form one session; every other kind
 * (prefill, conclusion, restore, conflict, signed) is an entry of its own. Pure code.
 */
import type { VersionMeta } from "@/modules/report/services";

/** One row of the history list. */
export interface HistorySession {
  /** The newest version of the session (the row opens it). */
  latest: VersionMeta;
  /** Every version of the session, newest first. */
  versions: VersionMeta[];
  /** Summed stats of the session. */
  stats: VersionMeta["stats"];
}

/**
 * Groups versions into sessions.
 *
 * @param versions - Versions, newest first (as the API pages them).
 * @param gapMs - A pause at least this long between two saves starts a new session.
 * @returns Sessions, newest first.
 */
export const groupSessions = (
  versions: readonly VersionMeta[],
  gapMs: number,
): HistorySession[] => {
  const sessions: HistorySession[] = [];
  for (const version of versions) {
    const last = sessions[sessions.length - 1];
    const oldest = last?.versions[last.versions.length - 1];
    const joins =
      last &&
      oldest &&
      version.kind === "edit" &&
      oldest.kind === "edit" &&
      Date.parse(oldest.createdAt) - Date.parse(version.createdAt) < gapMs;
    if (joins) {
      last.versions.push(version);
      last.stats = {
        words: last.stats.words,
        charsDelta: last.stats.charsDelta + version.stats.charsDelta,
        ...(last.stats.wordsAdded !== undefined &&
        version.stats.wordsAdded !== undefined
          ? {
              wordsAdded: last.stats.wordsAdded + version.stats.wordsAdded,
              wordsRemoved:
                (last.stats.wordsRemoved ?? 0) +
                (version.stats.wordsRemoved ?? 0),
            }
          : {}),
        keyImagesAdded:
          last.stats.keyImagesAdded + version.stats.keyImagesAdded,
        keyImagesRemoved:
          last.stats.keyImagesRemoved + version.stats.keyImagesRemoved,
      };
    } else
      sessions.push({
        latest: version,
        versions: [version],
        stats: { ...version.stats },
      });
  }
  return sessions;
};
