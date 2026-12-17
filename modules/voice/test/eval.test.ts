/**
 * @jest-environment node
 *
 * The voice evaluation, replayed: every phrase of the corpus goes through the local route and the
 * planner's recorded answers on its captured screen, and every one must become the expected steps,
 * overall and in each category; a paraphrase of an action must do so without the planner. Breaks when the grammar, the matcher, the route or the
 * planner's prompt or request shape changes what phrases become (a changed prompt or request
 * needs new recordings: `scripts/voiceEval.ts`), and when a phrase lacks its recording.
 */
import {
  accuracy,
  CORPUS,
  evaluate,
  readRecordings,
} from "@/modules/voice/test/eval/evaluate";

/** The share of phrases understood: all of them. */
const BAR = 1;

describe("voice evaluation (recorded)", () => {
  it("understands the whole corpus, paraphrases of every action without the planner", async () => {
    const recordings = readRecordings();
    const outcomes = [];
    for (const item of CORPUS) outcomes.push(await evaluate(item, recordings));
    const missing = outcomes.filter(
      (outcome) => outcome.why === "no recording of the planner's answer",
    );
    expect(missing.map((outcome) => outcome.item.say)).toEqual([]);
    expect(
      outcomes
        .filter((outcome) => !outcome.passed)
        .map((outcome) => `${outcome.item.screen}: ${outcome.item.say}`),
    ).toEqual([]);
    expect(
      outcomes
        .filter(
          (outcome) =>
            outcome.item.category === "paraphrase" && outcome.by !== "local",
        )
        .map((outcome) => outcome.item.say),
    ).toEqual([]);
    const table = accuracy(outcomes);
    for (const [category, { passed, total }] of Object.entries(table))
      expect({ category, share: passed / total >= BAR }).toEqual({
        category,
        share: true,
      });
  });

  it("has at least 2000 phrases over every kind of request", () => {
    expect(CORPUS.length).toBeGreaterThanOrEqual(2000);
    expect(new Set(CORPUS.map((item) => item.category))).toEqual(
      new Set(["registry", "dock", "ui", "series", "asr", "paraphrase"]),
    );
  });
});
