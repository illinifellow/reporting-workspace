/**
 * Where the report's change highlight starts: the version before the reader's current editing
 * sitting, so the highlight shows what this reader changed in this sitting.
 *
 * Walking from the newest version back, the sitting is the run of the reader's own edits with no
 * pause longer than the configured gap (from now to the newest one, and between each two). The first
 * version outside it is the baseline: one authored by someone else (the prefill has no author), a
 * prefill, signed, reopened or restore version, or a version saved more than the gap before the next
 * one. A reopen ends a sitting as a sign does: after it, the highlight shows the edits made on the
 * reopened text.
 */
import type { VersionMeta } from "@/modules/report/services";

/**
 * Kinds that always close a sitting: the first text, a signing, a reopen of a signed report, a
 * restore of an old version.
 */
const BOUNDARY_KINDS: ReadonlySet<string> = new Set([
  "prefill",
  "signed",
  "reopened",
  "restore",
]);

/**
 * Picks the diff baseline among a page of versions.
 *
 * @param versions - Versions, newest first (one page of `GET …/report/versions`).
 * @param userId - The reader's user id; `null` when unknown (then every version is someone else's,
 *   and the newest version is the baseline).
 * @param gapMs - Longest pause inside one sitting, in milliseconds.
 * @param now - Current time, in milliseconds.
 * @returns The baseline version; the oldest on the page when the whole page is one sitting;
 *   `null` for an empty page.
 */
export const diffBaselineOf = (
  versions: readonly VersionMeta[],
  userId: string | null,
  gapMs: number,
  now: number,
): VersionMeta | null => {
  let newer = now;
  for (const version of versions) {
    const at = Date.parse(version.createdAt);
    if (
      BOUNDARY_KINDS.has(version.kind) ||
      userId === null ||
      version.authorId !== userId ||
      newer - at > gapMs
    )
      return version;
    newer = at;
  }
  return versions.at(-1) ?? null;
};
