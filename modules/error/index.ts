/**
 * Error layer of the client: the shared error codes and their user-facing sentences.
 */
import { defineStrings } from "@/modules/i18n";
import rawStrings from "@/modules/error/strings.yaml";

export {
  ERROR_CODES,
  isErrorBody,
  type ErrorBody,
  type ErrorCode,
  type ErrorIssue,
} from "@/modules/error/codes";

/** Strings of the error layer. */
export interface ErrorStrings {
  /** Sentence per generic error code. */
  codes: Record<string, string>;
  /** Sentence for a code without its own. */
  fallback: string;
  /** Copy of the error screens (`modules/error/screen`). */
  screen: {
    notFoundHeading: string;
    notFoundMessage: string;
    serverHeading: string;
    serverMessage: string;
    crashHeading: string;
    reference: string;
    crashMessage: string;
    paneHeading: string;
    paneMessage: string;
    redirect: string;
    home: string;
    reload: string;
    retry: string;
  };
}

/** Resolver of the error layer's strings per locale. */
export const resolveErrorStrings = defineStrings<ErrorStrings>(
  rawStrings,
  "modules/error/strings.yaml",
);

/**
 * Picks the user-facing sentence of an error code.
 *
 * @param strings - Resolved error strings.
 * @param code - An error code, or `null` for a failure without one (network down).
 * @returns The code's sentence, else the fallback.
 */
export const describeErrorCode = (
  strings: ErrorStrings,
  code: string | null,
): string =>
  code &&
  typeof strings.codes[code] === "string" &&
  strings.codes[code] !== code
    ? strings.codes[code]
    : strings.fallback;
