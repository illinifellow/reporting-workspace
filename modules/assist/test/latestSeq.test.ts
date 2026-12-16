/**
 * The helpers (Conclusion, AI review) call the server on the saved version: when the seq moved under
 * the reader with the same text, the call goes once more on the server's latest; other text is a
 * conflict for the merge, never "the server refused the text". Breaks if a stale seq fails the
 * helper, or a newer text elsewhere is silently worked on.
 */
import { runSaga } from "redux-saga";
import { onLatestSeqSaga } from "@/modules/assist/sagas";
import { ApiRequestError } from "@/modules/http";
import { REPORT_INITIAL_STATE } from "@/modules/report/reducer";
import type { DocumentNode } from "@/modules/report/schema";

const CASE = "c0000000-0000-4000-8000-000000000001";

const docOf = (text: string): DocumentNode => ({
  type: "doc",
  content: [{ type: "paragraph", content: [{ type: "text", text }] }],
});

/** A 409 naming the server's latest version. */
const conflict = (seq: number, text: string) =>
  new ApiRequestError(409, "REPORT_VERSION_CONFLICT", null, null, {
    error: {
      code: "REPORT_VERSION_CONFLICT",
      latest: { seq, document: docOf(text), createdAt: "x" },
    },
  });

/** Runs the helper call against a report saved at seq 3 with the text "mine". */
const run = (request: (baseSeq: number) => Promise<string>) => {
  const dispatched: { type: string }[] = [];
  const state = {
    report: {
      ...REPORT_INITIAL_STATE,
      data: {
        ...REPORT_INITIAL_STATE.data,
        caseId: CASE,
        baseSeq: 3,
        epoch: 1,
        savedDocument: docOf("mine"),
      },
    },
  };
  const task = runSaga(
    {
      getState: () => state,
      dispatch: (action: { type: string }) => dispatched.push(action),
    },
    onLatestSeqSaga<string>,
    CASE,
    (baseSeq) => request(baseSeq),
  );
  return { done: task.toPromise() as Promise<string>, dispatched };
};

describe("helpers on the latest seq", () => {
  it("calls once more on the server's latest when only the seq moved", async () => {
    const seqs: number[] = [];
    const { done, dispatched } = run(async (baseSeq) => {
      seqs.push(baseSeq);
      if (baseSeq === 3) throw conflict(4, "mine");
      return "conclusion";
    });
    await expect(done).resolves.toBe("conclusion");
    expect(seqs).toEqual([3, 4]);
    expect(dispatched).toEqual([]);
  });

  it("hands a newer text elsewhere to the conflict flow and does not call again", async () => {
    const seqs: number[] = [];
    const { done, dispatched } = run(async (baseSeq) => {
      seqs.push(baseSeq);
      throw conflict(4, "theirs");
    });
    await expect(done).rejects.toMatchObject({
      code: "REPORT_VERSION_CONFLICT",
    });
    expect(seqs).toEqual([3]);
    expect(dispatched.map((action) => action.type)).toEqual([
      "report/VERSION_CONFLICT",
    ]);
  });
});
