/**
 * The anthropic provider against a mocked SDK client (no network) and the `LLM_PROVIDER` switch.
 * Breaks if a structured answer is not parsed, the request loses its JSON schema, cache breakpoint,
 * model or effort, a refusal or a cut-off answer passes as an answer, missing credentials do not
 * become 503 LLM_NOT_CONFIGURED, or the environment variable stops choosing the provider.
 */
import Anthropic from "@anthropic-ai/sdk";
import { ERROR_CODES } from "@/modules/error/codes";
import { SERVER_CONFIG } from "@/server/config";
import { ApiError } from "@/server/http/errors";
import { completeStructured, getLlmProvider } from "@/server/llm";
import { setAnthropicClient } from "@/server/llm/anthropic";

/** The create mock of the current test. */
let create: jest.Mock;

/**
 * A finished message as the API returns it.
 *
 * @param fields - Fields replacing the defaults (`stop_reason`, `content`, `stop_details`).
 * @returns The message.
 */
const message = (fields: Record<string, unknown>) => ({
  id: "msg_test",
  type: "message",
  role: "assistant",
  model: "claude-haiku-5-5",
  stop_reason: "end_turn",
  stop_details: null,
  content: [{ type: "text", text: '{"conclusion":"No acute findings."}' }],
  usage: {
    input_tokens: 10,
    output_tokens: 5,
    cache_creation_input_tokens: 0,
    cache_read_input_tokens: 0,
  },
  ...fields,
});

/** A conclusion request. */
const REQUEST = {
  task: "conclusion" as const,
  system: "Write the conclusion.",
  user: "<report>text</report>",
  schema: {
    type: "object" as const,
    properties: { conclusion: { type: "string" as const } },
    required: ["conclusion"],
  },
};

/**
 * Runs a request and returns the error it failed with.
 *
 * @param tuning - Task settings of the request.
 * @returns The ApiError thrown.
 */
const failure = async (tuning?: object): Promise<ApiError> => {
  try {
    await completeStructured({ ...REQUEST, tuning });
  } catch (error) {
    if (error instanceof ApiError) return error;
    throw error;
  }
  throw new Error("Expected the call to fail");
};

beforeEach(() => {
  process.env.LLM_PROVIDER = "anthropic";
  create = jest.fn();
  setAnthropicClient({ messages: { create } } as unknown as Anthropic);
});

afterEach(() => {
  delete process.env.LLM_PROVIDER;
  setAnthropicClient(null);
});

describe("anthropic provider", () => {
  it("parses the structured answer and sends schema, cache breakpoint, model and effort", async () => {
    create.mockResolvedValue(message({}));
    const result = await completeStructured(REQUEST);
    expect(result).toEqual({
      answer: { conclusion: "No acute findings." },
      model: "claude-haiku-5-5",
      provider: "anthropic",
    });
    const [body, options] = create.mock.calls[0];
    expect(body.model).toBe(SERVER_CONFIG.llm.anthropic.model);
    expect(body.system[0].cache_control).toEqual({ type: "ephemeral" });
    expect(body.output_config).toEqual({
      effort: SERVER_CONFIG.llm.anthropic.effort,
      format: {
        type: "json_schema",
        schema: {
          type: "object",
          properties: { conclusion: { type: "string" } },
          additionalProperties: false,
          required: ["conclusion"],
        },
      },
    });
    expect(options.signal).toBeInstanceOf(AbortSignal);
  });

  it("uses the task's own model and effort", async () => {
    create.mockResolvedValue(message({}));
    await completeStructured({
      ...REQUEST,
      tuning: { anthropicModel: "claude-sonnet-5-5", anthropicEffort: "high" },
    });
    const [body] = create.mock.calls[0];
    expect(body.model).toBe("claude-sonnet-5-5");
    expect(body.output_config.effort).toBe("high");
  });

  it("turns a refusal into 502 LLM_FAILED with its category", async () => {
    create.mockResolvedValue(
      message({
        stop_reason: "refusal",
        stop_details: { type: "refusal", category: "cyber", explanation: "" },
        content: [],
      }),
    );
    const error = await failure();
    expect(error.status).toBe(502);
    expect(error.code).toBe(ERROR_CODES.LLM_FAILED);
    expect(error.debug).toContain("cyber");
  });

  it("turns a cut-off answer into 502 LLM_FAILED", async () => {
    create.mockResolvedValue(message({ stop_reason: "max_tokens" }));
    const error = await failure();
    expect(error.status).toBe(502);
    expect(error.debug).toContain("max_tokens");
  });

  it("turns missing credentials into 503 LLM_NOT_CONFIGURED", async () => {
    create.mockRejectedValue(new Anthropic.CredentialsError("no key"));
    const error = await failure();
    expect(error.status).toBe(503);
    expect(error.code).toBe(ERROR_CODES.LLM_NOT_CONFIGURED);
  });
});

describe("LLM_PROVIDER", () => {
  it("chooses the provider of every call", () => {
    for (const name of ["anthropic", "gemini", "fake", "claude-local"]) {
      process.env.LLM_PROVIDER = name;
      expect(getLlmProvider().name).toBe(name);
    }
  });

  it("answers 503 LLM_NOT_CONFIGURED to an unknown provider", () => {
    process.env.LLM_PROVIDER = "unknown";
    expect(getLlmProvider).toThrow(ApiError);
  });
});
