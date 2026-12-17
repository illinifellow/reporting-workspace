/**
 * Deterministic provider for tests and e2e: the answer depends only on the request text.
 *
 * - conclusion: "Findings summarised: " plus the first sentence of the report's Findings section;
 * - review: one `fix` suggestion quoting the report's first sentence, replaced by the same sentence with
 *   " (reviewed)" appended;
 * - plan: one step, the offered tool whose description shares the most words (of three letters or
 *   more) with the utterance, with the first value of each enum argument; no step when no word is
 *   shared. A question never comes.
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

/** Words of three letters or more, lower case. */
const wordsOf = (text: string): Set<string> =>
  new Set(text.toLowerCase().match(/[a-z0-9]{3,}/g) ?? []);

/**
 * Arguments made of the first value of each enum property of a JSON schema.
 *
 * @param schema - The tool's argument schema, or `null`.
 * @returns The arguments as a JSON string.
 */
const firstEnumArgs = (schema: unknown): string => {
  const properties = (
    schema as { properties?: Record<string, { enum?: unknown[] }> } | null
  )?.properties;
  const args = Object.fromEntries(
    Object.entries(properties ?? {})
      .filter(
        ([, property]) => Array.isArray(property.enum) && property.enum.length,
      )
      .map(([name, property]) => [name, (property.enum as unknown[])[0]]),
  );
  return JSON.stringify(args);
};

/**
 * The fake plan of a voice request.
 *
 * @param user - The user message with the request JSON between `<request>` tags.
 * @returns The answer in the planner's shape.
 */
const fakePlan = (user: string) => {
  const raw = user.match(/<request>\n?([\s\S]*?)\n?<\/request>/)?.[1] ?? "{}";
  const request = JSON.parse(raw) as {
    utterance?: string;
    tools?: { id: string; description: string; args: unknown }[];
  };
  const said = wordsOf(request.utterance ?? "");
  let best: { id: string; args: unknown; score: number } | null = null;
  for (const tool of request.tools ?? []) {
    const score = [...wordsOf(tool.description)].filter((word) =>
      said.has(word),
    ).length;
    if (score > (best?.score ?? 0))
      best = { id: tool.id, args: tool.args, score };
  }
  return {
    steps: best ? [{ commandId: best.id, args: firstEnumArgs(best.args) }] : [],
    rest: "",
    question: { text: "", choices: [] },
  };
};

/** The fake provider. */
export const fakeProvider: LlmProvider = {
  name: "fake",
  complete: async (request) => {
    if (request.task === "plan")
      return { answer: fakePlan(request.user), model: "fake" };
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
                kind: "fix",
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
