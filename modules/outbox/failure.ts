/**
 * What kind of failure a refused or unanswered write met, and what the reader is told about it.
 *
 * - transient: no answer (network, timeout), 408, 429, 5xx, or a code that clears on its own
 *   (`transientCodes`: a key image still on its way up); the journal sends the write again by
 *   itself, nobody is offered a Retry.
 * - permanent: every other refusal (409, 403, 422, 423, …); sending the same write again gets the
 *   same answer, so it is never offered again: its owner settles it (re-base, conflict decision) or
 *   the reader discards it.
 */
import { OUTBOX_CONFIG } from "@/modules/outbox/config";
import { formatUiString } from "@/modules/i18n";
import type { OutboxStrings } from "@/modules/outbox/strings";

/** Kind of a failure. */
export type FailureKind = "transient" | "permanent";

/**
 * @param failure - Status (`0` for no answer) and code of the failed request.
 * @returns Whether the journal retries it on its own (`transient`) or it needs a decision.
 */
export const classifyFailure = ({
  status,
  code,
}: {
  status: number;
  code?: string | null;
}): FailureKind =>
  status === 0 ||
  status === 408 ||
  status === 429 ||
  status >= 500 ||
  (code !== null &&
    code !== undefined &&
    OUTBOX_CONFIG.transientCodes.includes(code))
    ? "transient"
    : "permanent";

/** The notice of a permanent refusal. */
export interface RefusedNotice {
  message: string;
  /** Whether the notice links to the Sync panel (never while the panel is open). */
  openSync: boolean;
}

/**
 * Picks the copy of the notice of a refused write.
 *
 * @param strings - The journal's notice copy.
 * @param subject - What the write was about, or `null`.
 * @param syncOpen - Whether the Sync panel is open now.
 * @returns The message and whether it carries the "Open Sync" link.
 */
export const refusedNotice = (
  strings: OutboxStrings["toasts"],
  subject: string | null | undefined,
  syncOpen: boolean,
): RefusedNotice => {
  const template = subject
    ? syncOpen
      ? strings.refusedInSync
      : strings.refused
    : syncOpen
      ? strings.refusedNoSubjectInSync
      : strings.refusedNoSubject;
  return {
    message: subject ? formatUiString(template, { subject }) : template,
    openSync: !syncOpen,
  };
};
