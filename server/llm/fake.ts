/**
 * Deterministic provider for tests and e2e: the answer depends only on the request text.
 *
 * - conclusion: "Findings summarised: " plus the first sentence of the report's Findings section;
 * - review: one suggestion quoting the report's first sentence, replaced by the same sentence with
 *   " (reviewed)" appended.
 */
import type { LlmProvider } from "@/server/llm";

/**
 * Text between `<report>` tags.
 *
 * @param user - The user message.
 * @returns The report text.
 */
const reportText = (user: string): string =>
  user.match(/<report>\n?([\s\S]*?)\n?<\/report>/)?.[1] ?? user;

/** The fake provider. */
export const fakeProvider: LlmProvider = {
  name: "fake",
  complete: async (request) => {
    const text = reportText(request.user);
    const sentences = text.match(/[^.\n]+\./g) ?? [];
    if (request.task === "conclusion") {
      const findings = text.split(/\nFindings\n/i)[1] ?? text;
      const first =
        findings.match(/[^.\n]+\./)?.[0]?.trim() ?? "No findings were stated.";
      return {
        answer: { conclusion: `Findings summarised: ${first}` },
        model: "fake",
      };
    }
    const quote = sentences.map((sentence) => sentence.trim()).find(Boolean);
    return {
      answer: {
        suggestions: quote
          ? [
              {
                quote,
                problem: "Fake review remark.",
                replacement: `${quote} (reviewed)`,
              },
            ]
          : [],
      },
      model: "fake",
    };
  },
};
