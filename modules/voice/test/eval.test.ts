/**
 * @jest-environment node
 *
 * The voice evaluation, replayed: every phrase of the corpus goes through the local route and the
 * planner's recorded answers on its captured screen, and at least 95% must become the expected
 * steps, overall and in each category. Breaks when the grammar, the matcher, the route or the
 * planner's prompt or request shape changes what phrases become (a changed prompt or request
 * needs new recordings: `scripts/voiceEval.ts`), and when a phrase lacks its recording.
 */
import {
  accuracy,
  CORPUS,
  evaluate,
  readRecordings,
} from "@/modules/voice/test/eval/evaluate";

/** The least share of phrases understood. */
const BAR = 0.95;

describe("voice evaluation (recorded)", () => {
  it("understands at least 95% of the corpus, in every category", async () => {
    const recordings = readRecordings();
    const outcomes = [];
    for (const item of CORPUS) outcomes.push(await evaluate(item, recordings));
    const missing = outcomes.filter(
      (outcome) => outcome.why === "no recording of the planner's answer",
    );
    expect(missing.map((outcome) => outcome.item.say)).toEqual([]);
    const table = accuracy(outcomes);
    for (const [category, { passed, total }] of Object.entries(table))
      expect({ category, share: passed / total >= BAR }).toEqual({
        category,
        share: true,
      });
  });

  it("has at least 400 phrases over every kind of request", () => {
    expect(CORPUS.length).toBeGreaterThanOrEqual(400);
    expect(new Set(CORPUS.map((item) => item.category))).toEqual(
      new Set(["registry", "dock", "ui", "series", "asr"]),
    );
  });
});
