/**
 * Autosave scheduling: a burst of edits settles into one version, saves run one after another from
 * the latest base, failures keep the text and come back, a conflict stops saving and keeps the text.
 * Breaks if every keystroke becomes a version, two saves race from one base, an offline save is
 * lost instead of retried, or a 409 overwrites the reader's text.
 */
import { assistSlice } from "@/modules/assist/reducer";
import { configureStore } from "@reduxjs/toolkit";
import createSagaMiddleware from "redux-saga";
import { caseActions, caseSlice } from "@/modules/case/reducer";
import { ApiRequestError } from "@/modules/http";
import { keyImageSlice } from "@/modules/keyimage/reducer";
import { REPORT_CONFIG } from "@/modules/report/config";
import { reportActions, reportSlice } from "@/modules/report/reducer";
import type { DocumentNode } from "@/modules/report/schema";
import { autosaveSaga } from "@/modules/report/sagas";
import * as services from "@/modules/report/services";

jest.mock("@/modules/report/services", () => ({
  ...jest.requireActual("@/modules/report/services"),
  postVersion: jest.fn(),
  pendingKeyImages: jest.fn(async () => []),
}));

const postVersion = services.postVersion as jest.MockedFunction<
  typeof services.postVersion
>;
const CASE = "c0000000-0000-4000-8000-000000000001";
const { changeDebounceMs, retryMs } = REPORT_CONFIG.autosave;

const docOf = (text: string): DocumentNode => ({
  type: "doc",
  content: [{ type: "paragraph", content: [{ type: "text", text }] }],
});

/** A store with the report's slices and only the autosave loop running. */
const startStore = () => {
  const saga = createSagaMiddleware();
  const store = configureStore({
    reducer: {
      case: caseSlice.reducer,
      report: reportSlice.reducer,
      keyImage: keyImageSlice.reducer,
      assist: assistSlice.reducer,
    },
    middleware: (defaults) =>
      defaults({ serializableCheck: false }).concat(saga),
  });
  saga.run(autosaveSaga);
  store.dispatch(caseActions.OPENED({ id: CASE }));
  store.dispatch(reportActions.GET_REPORT({ caseId: CASE }));
  store.dispatch(
    reportActions.GET_REPORT_SUCCEEDED({
      caseId: CASE,
      caseStatus: "unread",
      seq: 1,
      kind: "prefill",
      epoch: 1,
      document: docOf("prefill"),
      keyImageUrls: {},
      unsavedDocument: null,
      holdUntil: null,
      signedAt: null,
      clinicalHistory: "",
    }),
  );
  return store;
};

/** Lets timers and the promises they release run. */
const advance = async (ms: number) => {
  await jest.advanceTimersByTimeAsync(ms);
};

beforeEach(() => {
  jest.useFakeTimers();
  postVersion.mockReset();
});

afterEach(() => jest.useRealTimers());

describe("autosave", () => {
  it("settles a burst of edits into one version with the last text", async () => {
    postVersion.mockResolvedValue({
      version: { seq: 2, kind: "edit", createdAt: "2026-12-16T10:00:00Z" },
      status: "draft",
    });
    const store = startStore();
    for (const text of ["a", "ab", "abc", "abcd"]) {
      store.dispatch(
        reportActions.CHANGED({ caseId: CASE, document: docOf(text) }),
      );
      await advance(changeDebounceMs / 2);
    }
    expect(postVersion).not.toHaveBeenCalled();
    await advance(changeDebounceMs);
    expect(postVersion).toHaveBeenCalledTimes(1);
    expect(postVersion).toHaveBeenCalledWith(CASE, {
      baseSeq: 1,
      epoch: 1,
      document: docOf("abcd"),
    });
    expect(store.getState().report).toMatchObject({
      data: { baseSeq: 2, caseStatus: "draft", unsavedDocument: null },
      ui: { save: "saved" },
    });
  });

  it("saves the next burst from the version the first one created", async () => {
    postVersion
      .mockResolvedValueOnce({
        version: { seq: 2, kind: "edit", createdAt: "x" },
        status: "draft",
      })
      .mockResolvedValueOnce({
        version: { seq: 3, kind: "edit", createdAt: "x" },
        status: "draft",
      });
    const store = startStore();
    store.dispatch(
      reportActions.CHANGED({ caseId: CASE, document: docOf("one") }),
    );
    await advance(changeDebounceMs + 1);
    store.dispatch(
      reportActions.CHANGED({ caseId: CASE, document: docOf("two") }),
    );
    await advance(changeDebounceMs + 1);
    expect(postVersion.mock.calls.map(([, body]) => body.baseSeq)).toEqual([
      1, 2,
    ]);
  });

  it("keeps the text offline and saves it once the retry comes", async () => {
    postVersion
      .mockRejectedValueOnce(new ApiRequestError(0, null, null, null, null))
      .mockResolvedValueOnce({
        version: { seq: 2, kind: "edit", createdAt: "x" },
        status: "draft",
      });
    const store = startStore();
    store.dispatch(
      reportActions.CHANGED({ caseId: CASE, document: docOf("kept") }),
    );
    await advance(changeDebounceMs + 1);
    expect(store.getState().report.ui.save).toBe("offline");
    expect(store.getState().report.data.unsavedDocument).toEqual(docOf("kept"));
    await advance(retryMs + changeDebounceMs + 1);
    expect(postVersion).toHaveBeenCalledTimes(2);
    expect(store.getState().report.ui.save).toBe("saved");
  });

  it("stops saving on a conflict and keeps the reader's text", async () => {
    postVersion.mockRejectedValue(
      new ApiRequestError(409, "REPORT_VERSION_CONFLICT", null, null, {
        error: {
          code: "REPORT_VERSION_CONFLICT",
          latest: { seq: 5, document: docOf("other window"), createdAt: "x" },
        },
      }),
    );
    const store = startStore();
    store.dispatch(
      reportActions.CHANGED({ caseId: CASE, document: docOf("mine") }),
    );
    await advance(changeDebounceMs + 1);
    store.dispatch(
      reportActions.CHANGED({ caseId: CASE, document: docOf("mine 2") }),
    );
    await advance(changeDebounceMs + retryMs);
    expect(postVersion).toHaveBeenCalledTimes(1);
    expect(store.getState().report).toMatchObject({
      data: { unsavedDocument: docOf("mine 2"), conflict: { seq: 5 } },
      ui: { save: "conflict" },
    });
  });

  it("does not save a text equal to the saved version", async () => {
    const store = startStore();
    store.dispatch(
      reportActions.CHANGED({ caseId: CASE, document: docOf("prefill") }),
    );
    await advance(changeDebounceMs + 1);
    expect(postVersion).not.toHaveBeenCalled();
    expect(store.getState().report.ui.save).toBe("prefilled");
  });
});
