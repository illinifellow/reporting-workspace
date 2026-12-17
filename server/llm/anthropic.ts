/**
 * Anthropic provider: the Claude Messages API through the official SDK, with structured outputs.
 *
 * Credentials are resolved by the SDK itself (`ANTHROPIC_API_KEY`, `ANTHROPIC_AUTH_TOKEN` or a
 * signed-in profile), never logged. The model and effort are the task's own
 * (`request.tuning.anthropicModel`, `anthropicEffort`), else `llm.anthropic`. The answer shape is
 * enforced by `output_config.format` (JSON schema); the stable system prompt carries a cache
 * breakpoint. No credentials or a rejected key become 503 LLM_NOT_CONFIGURED; a refusal, a cut-off
 * answer or an API error becomes 502 LLM_FAILED with the reason. Token usage of every call is logged.
 */
import Anthropic from "@anthropic-ai/sdk";
import { ERROR_CODES } from "@/modules/error/codes";
import { logger } from "@/modules/logger";
import { SERVER_CONFIG } from "@/server/config";
import { ApiError } from "@/server/http/errors";
import type { AnswerSchema, LlmProvider } from "@/server/llm";

/**
 * Converts a schema to the structured-outputs form: every object closed with
 * `additionalProperties: false`, as the API requires.
 *
 * @param schema - The schema.
 * @returns The JSON schema sent in `output_config.format`.
 */
export const toAnthropicSchema = (
  schema: AnswerSchema,
): Record<string, unknown> => ({
  type: schema.type,
  ...(schema.description ? { description: schema.description } : {}),
  ...(schema.properties
    ? {
        properties: Object.fromEntries(
          Object.entries(schema.properties).map(([key, value]) => [
            key,
            toAnthropicSchema(value),
          ]),
        ),
      }
    : {}),
  ...(schema.type === "object" ? { additionalProperties: false } : {}),
  ...(schema.required ? { required: schema.required } : {}),
  ...(schema.enum ? { enum: schema.enum } : {}),
  ...(schema.items ? { items: toAnthropicSchema(schema.items) } : {}),
});

/** Client in use; created on the first call, replaced by tests. */
let client: Anthropic | null = null;

/**
 * Replaces the SDK client (tests), or resets it to be created again with `null`.
 *
 * @param replacement - The client, or `null`.
 */
export const setAnthropicClient = (replacement: Anthropic | null): void => {
  client = replacement;
};

/**
 * @returns The SDK client; created with the default credential chain on first use.
 */
const anthropicClient = (): Anthropic => (client ??= new Anthropic());

/**
 * Turns an SDK error into the adapter's error.
 *
 * @param error - What the SDK threw.
 * @returns 503 LLM_NOT_CONFIGURED for missing or rejected credentials, else 502 LLM_FAILED.
 */
const toApiError = (error: unknown): ApiError => {
  if (error instanceof Anthropic.CredentialsError)
    return new ApiError(
      503,
      ERROR_CODES.LLM_NOT_CONFIGURED,
      "ANTHROPIC_API_KEY is not set",
    );
  if (
    error instanceof Anthropic.AuthenticationError ||
    error instanceof Anthropic.PermissionDeniedError
  )
    return new ApiError(
      503,
      ERROR_CODES.LLM_NOT_CONFIGURED,
      "Anthropic rejected the API key",
    );
  if (error instanceof Anthropic.RateLimitError)
    return new ApiError(
      502,
      ERROR_CODES.LLM_FAILED,
      "Anthropic rate limit reached",
    );
  if (error instanceof Anthropic.APIUserAbortError)
    return new ApiError(
      502,
      ERROR_CODES.LLM_FAILED,
      "Language model timed out",
    );
  if (error instanceof Anthropic.APIConnectionError)
    return new ApiError(
      502,
      ERROR_CODES.LLM_FAILED,
      "Anthropic could not be reached",
    );
  if (error instanceof Anthropic.APIError)
    return new ApiError(
      502,
      ERROR_CODES.LLM_FAILED,
      `Anthropic answered ${error.status ?? "an error"}`,
    );
  return new ApiError(502, ERROR_CODES.LLM_FAILED, "Anthropic call failed");
};

/** The Anthropic provider. */
export const anthropicProvider: LlmProvider = {
  name: "anthropic",
  complete: async (request, signal) => {
    const defaults = SERVER_CONFIG.llm.anthropic;
    const model = request.tuning?.anthropicModel ?? defaults.model;
    const effort = request.tuning?.anthropicEffort ?? defaults.effort;
    let message: Anthropic.Message;
    try {
      message = await anthropicClient().messages.create(
        {
          model,
          max_tokens: defaults.maxTokens,
          system: [
            {
              type: "text",
              text: request.system,
              cache_control: { type: "ephemeral" },
            },
          ],
          messages: [{ role: "user", content: request.user }],
          output_config: {
            effort,
            format: {
              type: "json_schema",
              schema: toAnthropicSchema(request.schema),
            },
          },
        },
        { signal },
      );
    } catch (error) {
      throw toApiError(error);
    }
    const { usage } = message;
    logger.info("llm call", {
      provider: "anthropic",
      task: request.task,
      model: message.model,
      stopReason: message.stop_reason,
      inputTokens: usage.input_tokens,
      outputTokens: usage.output_tokens,
      cacheCreationTokens: usage.cache_creation_input_tokens,
      cacheReadTokens: usage.cache_read_input_tokens,
    });
    if (message.stop_reason === "refusal")
      throw new ApiError(
        502,
        ERROR_CODES.LLM_FAILED,
        `Anthropic refused the request${
          message.stop_details?.category
            ? ` (${message.stop_details.category})`
            : ""
        }`,
      );
    if (message.stop_reason !== "end_turn")
      throw new ApiError(
        502,
        ERROR_CODES.LLM_FAILED,
        `Anthropic stopped early: ${message.stop_reason ?? "unknown"}`,
      );
    const text = message.content
      .map((block) => (block.type === "text" ? block.text : ""))
      .join("");
    if (!text)
      throw new ApiError(
        502,
        ERROR_CODES.LLM_FAILED,
        "Anthropic answered no text",
      );
    return { answer: JSON.parse(text), model: message.model };
  },
};
