/**
 * The language-model adapter: one interface, four providers.
 *
 * - `anthropic` — the Claude API through the official SDK (`ANTHROPIC_API_KEY`), structured
 *   outputs, the model and effort of `llm.anthropic` or the task's own.
 * - `gemini` — the deployed stand: Gemini API free tier over REST (`x-goog-api-key` from
 *   `GEMINI_API_KEY`), structured JSON output, the configured models tried in order when one is
 *   missing, overloaded or out of quota.
 * - `fake` — deterministic answers built from the prompt text, for unit, API and e2e tests.
 * - `claude-local` — Claude Code (`claude -p`) on the developer's own machine, through his
 *   subscription. Local only: a subscription cannot serve a deployed server.
 *
 * The provider is `LLM_PROVIDER` when set, else `llm.provider` from the server config: this one
 * variable switches every model call (conclusion, review, voice planner). Every call
 * has the `llm.timeoutSeconds` limit, or its task's own (`request.tuning`). A failure becomes 502 LLM_FAILED; a provider without its key
 * becomes 503 LLM_NOT_CONFIGURED.
 */
import { ERROR_CODES } from "@/modules/error/codes";
import { SERVER_CONFIG } from "@/server/config";
import { ApiError } from "@/server/http/errors";
import { anthropicProvider } from "@/server/llm/anthropic";
import { claudeLocalProvider } from "@/server/llm/claudeLocal";
import { fakeProvider } from "@/server/llm/fake";
import { geminiProvider } from "@/server/llm/gemini";
import type { ANTHROPIC_EFFORTS, LlmProviderName } from "@/server/llm/names";

/** A JSON schema of the structured answer, in the subset every provider understands. */
export interface AnswerSchema {
  type: "object" | "array" | "string";
  properties?: Record<string, AnswerSchema>;
  required?: string[];
  items?: AnswerSchema;
  description?: string;
  /** Allowed values of a string. */
  enum?: string[];
}

/** One request. */
export interface LlmRequest {
  /** What the task is (`conclusion`, `review`, `plan`): the fake provider answers by it. */
  task: "conclusion" | "review" | "plan";
  /** Instructions. */
  system: string;
  /** Input inside tags: the report text, or the voice request. */
  user: string;
  /** Shape of the answer. */
  schema: AnswerSchema;
  /**
   * Model settings of this task, overriding the provider's defaults: `models` (Gemini, tried in
   * order), `thinkingLevel` (Gemini 3 models), `claudeModel` (claude-local), `anthropicModel` and `anthropicEffort` (anthropic) and
   * `timeoutSeconds`.
   * Omitted fields keep the defaults.
   */
  tuning?: {
    models?: string[];
    thinkingLevel?: "low" | "medium" | "high";
    claudeModel?: string;
    anthropicModel?: string;
    anthropicEffort?: (typeof ANTHROPIC_EFFORTS)[number];
    timeoutSeconds?: number;
  };
}

/** A provider. */
export interface LlmProvider {
  name: LlmProviderName;
  /**
   * Runs one request.
   *
   * @param request - The request.
   * @param signal - Aborts on timeout.
   * @returns The parsed JSON answer (not yet checked against the schema) and the model used.
   */
  complete: (
    request: LlmRequest,
    signal: AbortSignal,
  ) => Promise<{ answer: unknown; model: string }>;
}

/** Provider set by tests, overriding the configured one. */
let overrideProvider: LlmProvider | null = null;

/**
 * Replaces the provider (tests), or restores the configured one with `null`.
 *
 * @param provider - The provider, or `null`.
 */
export const setLlmProvider = (provider: LlmProvider | null): void => {
  overrideProvider = provider;
};

/**
 * The provider in use.
 *
 * @returns The override, else the one named by `LLM_PROVIDER` or the config.
 * @throws ApiError 503 LLM_NOT_CONFIGURED when `LLM_PROVIDER` names an unknown provider.
 */
export const getLlmProvider = (): LlmProvider => {
  if (overrideProvider) return overrideProvider;
  const name = process.env.LLM_PROVIDER || SERVER_CONFIG.llm.provider;
  const provider = {
    anthropic: anthropicProvider,
    gemini: geminiProvider,
    fake: fakeProvider,
    "claude-local": claudeLocalProvider,
  }[name];
  if (!provider)
    throw new ApiError(
      503,
      ERROR_CODES.LLM_NOT_CONFIGURED,
      "Unknown LLM_PROVIDER",
    );
  return provider;
};

/**
 * Runs a request on the provider in use, within the configured timeout.
 *
 * @param request - The request.
 * @returns The parsed answer and the model that produced it.
 * @throws ApiError 503 LLM_NOT_CONFIGURED, 502 LLM_FAILED (provider error, timeout, unparsable).
 */
export const completeStructured = async (
  request: LlmRequest,
): Promise<{ answer: unknown; model: string; provider: string }> => {
  const provider = getLlmProvider();
  const signal = AbortSignal.timeout(
    (request.tuning?.timeoutSeconds ?? SERVER_CONFIG.llm.timeoutSeconds) * 1000,
  );
  try {
    const result = await provider.complete(request, signal);
    return { ...result, provider: provider.name };
  } catch (error) {
    if (error instanceof ApiError) throw error;
    throw new ApiError(
      502,
      ERROR_CODES.LLM_FAILED,
      signal.aborted
        ? "Language model timed out"
        : "Language model call failed",
    );
  }
};
