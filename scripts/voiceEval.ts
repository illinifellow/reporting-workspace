/**
 * Runs the voice evaluation against the configured language model and records its answers.
 *
 * Every phrase of `modules/voice/test/eval/corpus.yaml` is routed as the workspace routes a heard
 * phrase; the words the local route leaves are planned by the model (`GEMINI_API_KEY`, the models
 * of `server/config.yaml` in order), unless an answer to the same prompt and request is already
 * recorded. New answers are saved after each phrase, so a run stopped by the model's daily quota
 * goes on where it stopped; answers no phrase uses any more are dropped at the end. Calls are spaced (`VOICE_EVAL_SPACING_MS`, default 4500) and a refused
 * call is retried after a pause. It prints accuracy per category and writes the outcomes as JSON to
 * the path given as the first argument, when one is. With `VOICE_EVAL_OFFLINE` set it asks nothing:
 * a phrase without a recording fails.
 *
 * Usage: `tsx --env-file=.env --require ./scripts/yamlRequire.cjs scripts/voiceEval.ts [out.json]`
 */
import fs from "node:fs";
import { geminiProvider } from "@/server/llm/gemini";
import { PLAN_PROMPT, PLAN_SCHEMA } from "@/server/voice/plan";
import {
  accuracy,
  CORPUS,
  evaluate,
  readRecordings,
  writeRecordings,
  type Outcome,
} from "@/modules/voice/test/eval/evaluate";

const SPACING_MS = Number(process.env.VOICE_EVAL_SPACING_MS ?? 4500);
const RETRIES = 12;
const RETRY_PAUSE_MS = 30_000;

/** @param ms - Milliseconds. @returns A promise resolved after them. */
const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

let lastCall = 0;

/**
 * Asks the model one planner request, spaced from the last call and retried when refused.
 *
 * @param request - The request.
 * @returns The model's raw answer.
 * @throws Error when every retry was refused.
 */
const ask = async (request: unknown): Promise<unknown> => {
  for (let attempt = 1; ; attempt += 1) {
    const wait = lastCall + SPACING_MS - Date.now();
    if (wait > 0) await pause(wait);
    lastCall = Date.now();
    try {
      const { answer } = await geminiProvider.complete(
        {
          task: "plan",
          system: PLAN_PROMPT,
          user: `<request>\n${JSON.stringify(request)}\n</request>`,
          schema: PLAN_SCHEMA,
        },
        AbortSignal.timeout(60_000),
      );
      return answer;
    } catch (error) {
      if (attempt >= RETRIES) throw error;
      console.warn(
        `model refused (${(error as Error).message}); retry ${attempt}`,
      );
      await pause(RETRY_PAUSE_MS);
    }
  }
};

const main = async () => {
  const recordings = readRecordings();
  const outcomes: Outcome[] = [];
  for (const [index, item] of CORPUS.entries()) {
    const outcome = await evaluate(
      item,
      recordings,
      process.env.VOICE_EVAL_OFFLINE ? undefined : ask,
    );
    outcomes.push(outcome);
    writeRecordings(recordings);
    if (!outcome.passed)
      console.log(`✗ [${item.category}] ${item.say} — ${outcome.why}`);
    if ((index + 1) % 25 === 0) console.log(`${index + 1}/${CORPUS.length}`);
  }
  // Answers to requests no phrase makes any more (an older prompt or screen) are dropped.
  const used = new Set(
    outcomes.flatMap((outcome) => (outcome.key ? [outcome.key] : [])),
  );
  writeRecordings(
    Object.fromEntries(
      Object.entries(recordings).filter(([key]) => used.has(key)),
    ),
  );
  const table = accuracy(outcomes);
  for (const [name, { passed, total }] of Object.entries(table))
    console.log(
      `${name}: ${passed}/${total} = ${((passed / total) * 100).toFixed(1)}%`,
    );
  const out = process.argv[2];
  if (out)
    fs.writeFileSync(
      out,
      JSON.stringify(
        {
          table,
          outcomes: outcomes.map(({ item, steps, rest, by, passed, why }) => ({
            say: item.say,
            screen: item.screen,
            category: item.category,
            by,
            passed,
            why,
            steps,
            rest,
          })),
        },
        null,
        1,
      ),
    );
};

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
