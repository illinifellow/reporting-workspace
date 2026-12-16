/**
 * Gemini provider: `generateContent` over REST with a JSON response schema.
 *
 * The key is `GEMINI_API_KEY` (an AI Studio key on the free tier), sent as `x-goog-api-key`, never
 * logged. The models of `llm.gemini.models` are tried in order; a model that answers 404, 429 or
 * 503 passes the request to the next one.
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
  ...(schema.items ? { items: toGeminiSchema(schema.items) } : {}),
});

/** The Gemini provider. */
export const geminiProvider: LlmProvider = {
  name: "gemini",
  complete: async (request, signal) => {
    const key = process.env.GEMINI_API_KEY;
    if (!key)
      throw new ApiError(
        503,
        ERROR_CODES.LLM_NOT_CONFIGURED,
        "GEMINI_API_KEY is not set",
      );
    const { endpoint, models } = SERVER_CONFIG.llm.gemini;
    let lastStatus = 0;
    for (const model of models) {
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
              responseMimeType: "application/json",
              responseSchema: toGeminiSchema(request.schema),
            },
          }),
        },
      );
      lastStatus = response.status;
      if (NEXT_MODEL_STATUSES.has(response.status)) continue;
      if (!response.ok) break;
      const body = (await response.json()) as {
        candidates?: { content?: { parts?: { text?: string }[] } }[];
      };
      const text = body.candidates?.[0]?.content?.parts
        ?.map((part) => part.text ?? "")
        .join("");
      if (!text) break;
      return { answer: JSON.parse(text), model };
    }
    throw new ApiError(
      502,
      ERROR_CODES.LLM_FAILED,
      `Gemini answered ${lastStatus || "nothing usable"}`,
    );
  },
};
