/**
 * Gemini provider: `generateContent` over REST with a JSON response schema.
 *
 * The keys are `GEMINI_API_KEYS` (several AI Studio keys, comma-separated, each with its own free
 * quota) or `GEMINI_API_KEY`, sent as `x-goog-api-key`, never logged. Every key is tried with the
 * models of `llm.gemini.models` (or the task's own list, `request.tuning.models`) in order, with the
 * task's thinking level on Gemini 3 models; a model that answers 404, 429, 500 or 503 passes the
 * request to the next one. When every pair was refused that way, the whole round is tried again after
 * each wait of `llm.gemini.retryMs`, as long as the call's time allows.
 */
import { ERROR_CODES } from "@/modules/error/codes";
import { SERVER_CONFIG } from "@/server/config";
import { ApiError } from "@/server/http/errors";
import type { AnswerSchema, LlmProvider } from "@/server/llm";

/** Statuses that move on to the next model. */
const NEXT_MODEL_STATUSES = new Set([404, 429, 500, 503]);

/**
 * Converts a schema to Gemini's `responseSchema` (upper-case type names).
 *
 * @param schema - The schema.
 * @returns Gemini's form.
 */
const toGeminiSchema = (schema: AnswerSchema): Record<string, unknown> => ({
  type: schema.type.toUpperCase(),
  ...(schema.description ? { description: schema.description } : {}),
  ...(schema.properties
    ? {
        properties: Object.fromEntries(
          Object.entries(schema.properties).map(([key, value]) => [
            key,
            toGeminiSchema(value),
          ]),
        ),
      }
    : {}),
  ...(schema.required ? { required: schema.required } : {}),
  ...(schema.enum ? { format: "enum", enum: schema.enum } : {}),
  ...(schema.items ? { items: toGeminiSchema(schema.items) } : {}),
});

/**
 * @returns The configured keys, in order; empty when none is set.
 */
const geminiKeys = (): string[] =>
  (process.env.GEMINI_API_KEYS || process.env.GEMINI_API_KEY || "")
    .split(",")
    .map((key) => key.trim())
    .filter(Boolean);

/**
 * Waits, unless the call is aborted first.
 *
 * @param ms - How long.
 * @param signal - The call's abort signal.
 * @returns Resolves after the wait or at the abort.
 */
const pause = (ms: number, signal: AbortSignal): Promise<void> =>
  new Promise((resolve) => {
    const timer = setTimeout(resolve, ms);
    signal.addEventListener("abort", () => {
      clearTimeout(timer);
      resolve();
    });
  });

/** The Gemini provider. */
export const geminiProvider: LlmProvider = {
  name: "gemini",
  complete: async (request, signal) => {
    const keys = geminiKeys();
    if (!keys.length)
      throw new ApiError(
        503,
        ERROR_CODES.LLM_NOT_CONFIGURED,
        "GEMINI_API_KEY is not set",
      );
    const { endpoint, retryMs } = SERVER_CONFIG.llm.gemini;
    const models = request.tuning?.models ?? SERVER_CONFIG.llm.gemini.models;
    const thinkingLevel = request.tuning?.thinkingLevel;
    let lastStatus = 0;
    const pairs = keys.flatMap((key) =>
      models.map((model) => ({ key, model })),
    );
    for (const wait of [0, ...retryMs]) {
      if (wait) await pause(wait, signal);
      if (signal.aborted) break;
      let refused = true;
      for (const { key, model } of pairs) {
        const response = await fetch(
          `${endpoint}/models/${model}:generateContent`,
          {
            method: "POST",
            signal,
            headers: {
              "content-type": "application/json",
              "x-goog-api-key": key,
            },
            body: JSON.stringify({
              systemInstruction: { parts: [{ text: request.system }] },
              contents: [{ role: "user", parts: [{ text: request.user }] }],
              generationConfig: {
                temperature: 0.2,
                // Only Gemini 3 models take a thinking level; older ones answer 400 to it.
                ...(thinkingLevel && /^gemini-3/.test(model)
                  ? { thinkingConfig: { thinkingLevel } }
                  : {}),
                responseMimeType: "application/json",
                responseSchema: toGeminiSchema(request.schema),
              },
            }),
          },
        );
        lastStatus = response.status;
        if (NEXT_MODEL_STATUSES.has(response.status)) continue;
        if (!response.ok) {
          refused = false;
          break;
        }
        const body = (await response.json()) as {
          candidates?: { content?: { parts?: { text?: string }[] } }[];
        };
        const text = body.candidates?.[0]?.content?.parts
          ?.map((part) => part.text ?? "")
          .join("");
        if (!text) {
          refused = false;
          break;
        }
        return { answer: JSON.parse(text), model };
      }
      if (!refused) break;
    }
    throw new ApiError(
      502,
      ERROR_CODES.LLM_FAILED,
      `Gemini answered ${lastStatus || "nothing usable"}`,
    );
  },
};
