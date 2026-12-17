/**
 * Copy of the outbound journal's notices, resolved per locale.
 */
import { defineStrings } from "@/modules/i18n";
import rawStrings from "@/modules/outbox/strings.yaml";

/** Notice copy of one locale. */
export interface OutboxStrings {
  toasts: {
    offline: string;
    backOnline: string;
    backOnlineSigned: string;
    backOnlineNothingSent: string;
    refused: string;
    refusedNoSubject: string;
    refusedInSync: string;
    refusedNoSubjectInSync: string;
    openSync: string;
    dropped: string;
  };
}

/** Resolver of the journal's copy. */
export const resolveOutboxStrings = defineStrings<OutboxStrings>(
  rawStrings,
  "modules/outbox/strings.yaml",
);
