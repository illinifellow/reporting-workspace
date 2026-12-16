/**
 * Where the sync centre reads its lists from: the offline action journal.
 *
 * The journal itself (report versions, key images, signatures, settings, voice log, each with
 * its state and attempts) arrives with offline work; until then this source answers that nothing
 * is waiting and nothing has been sent, which is true of a workspace that keeps nothing offline.
 */

/** State of one journal entry. */
export type JournalState =
  "queued" | "sending" | "sent" | "refused" | "conflict";

/** One action waiting in, or recently sent from, the journal. */
export interface JournalEntry {
  id: string;
  /** Case the action belongs to, or `null` for settings and similar. */
  caseLabel: string | null;
  /** What the action is, in the reader's words. */
  label: string;
  state: JournalState;
  /** Attempt times, ms since epoch. */
  attempts: number[];
  /** Why the server refused it, when it did. */
  reason: string | null;
}

/** What the sync centre shows. */
export interface SyncSnapshot {
  entries: JournalEntry[];
  lastSyncAt: number | null;
}

/**
 * Reads the journal.
 *
 * @returns The entries and the time of the last successful send.
 */
export const readSyncSnapshot = (): SyncSnapshot => ({
  entries: [],
  lastSyncAt: null,
});
