/**
 * The review evaluation, replayed: every report of the corpus (junk lines, glued junk, a side
 * contradiction, missing sections, an impossible level, a duplicated sentence, a clean report) goes
 * through the stray-text check and the model's recorded answer, through the server filter, and must
 * yield the expected suggestions. The stray-text check, which needs no model, must find exactly its
 * expected junk on every report and nothing on the others. Breaks when the check, the filter, the
 * prompt or the text the model reads changes what a review suggests (a changed prompt or text needs
 * new recordings: `scripts/reviewEval.ts`).
 */
import {
  CORPUS,
  evaluate,
  evaluateStray,
  readRecordings,
  reviewRequest,
} from "@/server/test/reviewEval/evaluate";

const recordings = readRecordings();

describe("review evaluation: stray-text check (no model)", () => {
  /** Each report's junk is found as the delete or fix the reader applies, and a report without junk gets nothing. */
  it.each(CORPUS.map((item) => [item.id, item] as const))("%s", (_id, item) => {
    expect(evaluateStray(item).why).toBe("");
  });

  it("covers every kind of problem the review is asked to catch", () => {
    expect(CORPUS.map((item) => item.id)).toEqual([
      "garbage-lines",
      "glued-junk",
      "side-contradiction",
      "missing-sections",
      "impossible-level",
      "duplicated-sentence",
      "clean",
      "duplicated-paragraph-sentence",
    ]);
  });
});

describe("review evaluation: recorded model answers", () => {
  /** The recorded answer, through the filter with the stray-text items, gives the expected suggestions; a report without a recording fails. */
  it.each(CORPUS.map((item) => [item.id, item] as const))(
    "%s",
    async (_id, item) => {
      expect(recordings[reviewRequest(item).key]).toBeDefined();
      expect((await evaluate(item, recordings)).why).toBe("");
    },
  );
});
