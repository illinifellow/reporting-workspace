/**
 * Runs the review evaluation against the configured language model and records its answers.
 *
 * Every report of `server/test/reviewEval/corpus.yaml` is reviewed as the server reviews one: the
 * stray-text check, then the model (the provider of `LLM_PROVIDER`, else `llm.provider` of
 * `server/config.yaml`, with the review's own models, effort and time limit), unless an answer to
 * the same prompt and text is already recorded; both go through the server filter. New answers are
 * saved after each report; answers no report uses any more are dropped at the end. It prints each
 * report's verdict and the share passed. With `REVIEW_EVAL_OFFLINE` set it asks nothing: a report
 * without a recording fails.
 *
 * Usage: `LLM_PROVIDER=anthropic yarn tsx --env-file=.env --require ./scripts/yamlRequire.cjs scripts/reviewEval.ts`
 * (the provider's key in `.env`). Commit the updated `server/test/reviewEval/recordings.json`; the
 * replay test then judges every report.
 */
import { REVIEW_PROMPT, REVIEW_SCHEMA } from "@/server/assist/prompts";
import { SERVER_CONFIG } from "@/server/config";
import { completeStructured } from "@/server/llm";
import {
  CORPUS,
  evaluate,
  readRecordings,
  writeRecordings,
  type RecordedAnswer,
} from "@/server/test/reviewEval/evaluate";

/**
 * Asks the model one review, with the tuning `reviewReport` uses.
 *
 * @param user - The wrapped report text.
 * @returns The raw answer with the provider and model.
 * @throws ApiError when the model fails or times out.
 */
const ask = async (user: string): Promise<RecordedAnswer> => {
  const {
    geminiModels,
    thinkingLevel,
    claudeModel,
    anthropicModel,
    anthropicEffort,
    timeoutSeconds,
  } = SERVER_CONFIG.llm.review;
  const { answer, model, provider } = await completeStructured({
    task: "review",
    system: REVIEW_PROMPT,
    user,
    schema: REVIEW_SCHEMA,
    tuning: {
      models: geminiModels,
      thinkingLevel,
      claudeModel,
      anthropicModel,
      anthropicEffort,
      timeoutSeconds,
    },
  });
  return { provider, model, answer };
};

const main = async () => {
  const recordings = readRecordings();
  const used = new Set<string>();
  let passed = 0;
  for (const item of CORPUS) {
    const outcome = await evaluate(
      item,
      recordings,
      process.env.REVIEW_EVAL_OFFLINE ? undefined : ask,
    );
    used.add(outcome.key);
    writeRecordings(recordings);
    if (outcome.passed) passed += 1;
    console.log(
      `${outcome.passed ? "✓" : "✗"} ${item.id}${outcome.why ? ` — ${outcome.why}` : ""}`,
    );
  }
  writeRecordings(
    Object.fromEntries(
      Object.entries(recordings).filter(([key]) => used.has(key)),
    ),
  );
  console.log(`passed ${passed}/${CORPUS.length}`);
};

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
