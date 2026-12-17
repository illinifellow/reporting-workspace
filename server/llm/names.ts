/**
 * Names of the language-model providers, the values `LLM_PROVIDER` and `llm.provider` accept. Kept
 * apart from the adapter so the server config can validate against it without importing providers.
 */
export const LLM_PROVIDER_NAMES = [
  "anthropic",
  "gemini",
  "fake",
  "claude-local",
] as const;

/** One provider name. */
export type LlmProviderName = (typeof LLM_PROVIDER_NAMES)[number];

/** Thinking efforts the anthropic provider accepts (`output_config.effort`). */
export const ANTHROPIC_EFFORTS = [
  "low",
  "medium",
  "high",
  "xhigh",
  "max",
] as const;
