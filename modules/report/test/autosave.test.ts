/**
 * Autosave through the outbound journal: a burst of edits settles into one version, saves run one
 * after another from the latest base, an offline save stays in the journal and goes once the server
 * answers again, a conflict stops saving and keeps the text. Breaks if every keystroke becomes a
 * version, two saves race from one base, an offline save is lost instead of replayed, a 409
 * overwrites the reader's text, the worklist keeps showing a case as unread after its first save, or
 * a save of the text already waiting moves it behind a sign queued after it.
 */
import { configureStore } from "@reduxjs/toolkit";
import createSagaMiddleware, { type Task } from "redux-saga";
import { all, fork } from "redux-saga/effects";
import { assistSlice } from "@/modules/assist/reducer";
import { caseActions, caseSlice } from "@/modules/case/reducer";
import * as http from "@/modules/http";
import { ApiRequestError } from "@/modules/http";
import { keyImageSlice } from "@/modules/keyimage/reducer";
import { lateralitySlice } from "@/modules/laterality/reducer";
import { appendWrite, listRows } from "@/modules/outbox";
import { OUTBOX_CONFIG } from "@/modules/outbox/config";
import { outboxSlice } from "@/modules/outbox/reducer";
import { drainLoopSaga } from "@/modules/outbox/sagas";
import { REPORT_CONFIG } from "@/modules/report/config";
import { reportActions, reportSlice } from "@/modules/report/reducer";
import type { DocumentNode } from "@/modules/report/schema";
import { autosaveSaga } from "@/modules/report/sagas";
import { reportOutboxEffects } from "@/modules/report/sagas/outbox";
import { REPORT_WRITE_KINDS, reportLane } from "@/modules/report/services";
import { getWorkspaceDatabase } from "@/modules/storage";
import { worklistActions, worklistSlice } from "@/modules/worklist/reducer";

jest.mock("@/modules/http", () => ({
  ...jest.requireActual("@/modules/http"),
  apiRequest: jest.fn(),
}));

const apiRequest = http.apiRequest as jest.MockedFunction<
  typeof http.apiRequest
>;
const CASE = "c0000000-0000-4000-8000-000000000001";
const { changeDebounceMs } = REPORT_CONFIG.autosave;

/** Answers of the versions route, in order; every other route (the probe) answers `{}`. */
let versionAnswers: (() => unknown)[] = [];

/** @returns The bodies posted to the versions route. */
const postedVersions = () =>
  apiRequest.mock.calls
    .filter(([path]) => path.endsWith("/report/versions"))
    .map(
      ([, options]) => options?.body as { baseSeq: number; document: unknown },
    );

const docOf = (text: string): DocumentNode => ({
  type: "doc",
  content: [{ type: "paragraph", content: [{ type: "text", text }] }],
});

/** A version answer. */
const versionAnswer = (seq: number) => () => ({
  version: { seq, kind: "edit", createdAt: "2026-12-16T10:00:00Z" },
  status: "draft",
});

/** The sagas of the current test (cancelled after it, so no loop outlives its test). */
let running: Task | null = null;

/** A store with the report's slices, the autosave loop, the journal and its report side. */
const startStore = () => {
  const saga = createSagaMiddleware();
  const store = configureStore({
    reducer: {
      case: caseSlice.reducer,
      report: reportSlice.reducer,
      keyImage: keyImageSlice.reducer,
      assist: assistSlice.reducer,
      laterality: lateralitySlice.reducer,
      worklist: worklistSlice.reducer,
      outbox: outboxSlice.reducer,
    },
    middleware: (defaults) =>
      defaults({ serializableCheck: false }).concat(saga),
  });
  running = saga.run(function* root() {
    yield all([
      fork(autosaveSaga),
      fork(drainLoopSaga),
      ...reportOutboxEffects(),
    ]);
  });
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

/** Time IndexedDB and a pass of the journal take after a timer fires. */
const SETTLE_MS = 150;

/**
 * Lets `ms` of real time pass and the journal settle. The test runs on the real clock: IndexedDB
 * transactions (Dexie over fake-indexeddb) do not complete under fake timers.
 *
 * @param ms - Milliseconds.
 */
const advance = (ms: number) =>
  new Promise<void>((resolve) => setTimeout(resolve, ms + SETTLE_MS));

beforeEach(async () => {
  await (await getWorkspaceDatabase()).outbox.clear();
  versionAnswers = [];
  apiRequest.mockReset();
  apiRequest.mockImplementation(async (path) => {
    if (!path.endsWith("/report/versions")) return {} as never;
    const answer = versionAnswers.shift();
    if (!answer) throw new Error(`No answer for ${path}`);
    return answer() as never;
  });
});

afterEach(() => running?.cancel());

describe("autosave", () => {
  it("shows the case as a draft in the worklist once the first save lands", async () => {
    versionAnswers = [versionAnswer(2)];
    const store = startStore();
    store.dispatch(
      worklistActions.CASE_RECEIVED({
        id: CASE,
        status: "unread",
        holdUntil: null,
        signedAt: null,
        updatedAt: "2026-12-16T09:00:00Z",
        latestSeq: 1,
        patientName: "Test Patient",
        sex: "F",
        ageYears: 50,
        accession: "ACC-1",
        studyDate: "2026-12-16",
        region: "lumbar",
        description: "MR lumbar spine",
        receivedAt: "2026-12-16T08:00:00Z",
        priorsCount: 0,
        lastPriorDate: null,
        keyImagesCount: 0,
      }),
    );
    store.dispatch(
      reportActions.CHANGED({ caseId: CASE, document: docOf("first words") }),
    );
    await advance(changeDebounceMs + 1);
    expect(store.getState().worklist.data.cases[CASE].status).toBe("draft");
    expect(store.getState().outbox.data.items).toEqual([]);
  });

  it("settles a burst of edits into one version with the last text", async () => {
    versionAnswers = [versionAnswer(2)];
    const store = startStore();
    for (const text of ["a", "ab", "abc", "abcd"]) {
      store.dispatch(
        reportActions.CHANGED({ caseId: CASE, document: docOf(text) }),
      );
      await new Promise((resolve) => setTimeout(resolve, changeDebounceMs / 3));
    }
    expect(postedVersions()).toEqual([]);
    await advance(changeDebounceMs);
    expect(postedVersions()).toEqual([
      { baseSeq: 1, epoch: 1, document: docOf("abcd"), kind: "edit" },
    ]);
    expect(store.getState().report).toMatchObject({
      data: { baseSeq: 2, caseStatus: "draft", unsavedDocument: null },
      ui: { save: "saved" },
    });
  });

  it("saves the next burst from the version the first one created", async () => {
    versionAnswers = [versionAnswer(2), versionAnswer(3)];
    const store = startStore();
    store.dispatch(
      reportActions.CHANGED({ caseId: CASE, document: docOf("one") }),
    );
    await advance(changeDebounceMs + 1);
    store.dispatch(
      reportActions.CHANGED({ caseId: CASE, document: docOf("two") }),
    );
    await advance(changeDebounceMs + 1);
    expect(postedVersions().map((body) => body.baseSeq)).toEqual([1, 2]);
  });

  it("keeps the text offline in the journal and sends it once the server answers", async () => {
    versionAnswers = [
      () => {
        throw new ApiRequestError(0, null, null, null, null);
      },
      versionAnswer(2),
    ];
    const store = startStore();
    store.dispatch(
      reportActions.CHANGED({ caseId: CASE, document: docOf("kept") }),
    );
    await advance(changeDebounceMs + 1);
    expect(store.getState().report.ui.save).toBe("offline");
    expect(store.getState().report.data.unsavedDocument).toEqual(docOf("kept"));
    expect(await (await getWorkspaceDatabase()).outbox.count()).toBe(1);
    await advance(OUTBOX_CONFIG.retry.firstMs + 1);
    expect(postedVersions()).toHaveLength(2);
    expect(await (await getWorkspaceDatabase()).outbox.count()).toBe(0);
    expect(store.getState().report.ui.save).toBe("saved");
  });

  it("stops saving on a conflict and keeps the reader's text", async () => {
    versionAnswers = [
      () => {
        throw new ApiRequestError(409, "REPORT_VERSION_CONFLICT", null, null, {
          error: {
            code: "REPORT_VERSION_CONFLICT",
            latest: { seq: 5, document: docOf("other window"), createdAt: "x" },
          },
        });
      },
    ];
    const store = startStore();
    store.dispatch(
      reportActions.CHANGED({ caseId: CASE, document: docOf("mine") }),
    );
    await advance(changeDebounceMs + 1);
    store.dispatch(
      reportActions.CHANGED({ caseId: CASE, document: docOf("mine 2") }),
    );
    await advance(changeDebounceMs + OUTBOX_CONFIG.retry.firstMs);
    expect(postedVersions()).toHaveLength(1);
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
    expect(postedVersions()).toEqual([]);
    expect(store.getState().report.ui.save).toBe("prefilled");
  });

  // After an offline sign, saving the same text again put a new write of it behind the sign: the
  // sign went out first, named a version that did not exist yet and was refused.
  it("keeps the waiting text ahead of a sign queued after it when the same text is saved again", async () => {
    apiRequest.mockImplementation(async () => {
      throw new ApiRequestError(0, null, null, null, null);
    });
    const store = startStore();
    store.dispatch(
      reportActions.CHANGED({ caseId: CASE, document: docOf("offline") }),
    );
    await advance(changeDebounceMs + 1);
    await appendWrite({
      lane: reportLane(CASE),
      kind: REPORT_WRITE_KINDS.sign,
      caseId: CASE,
      epoch: 1,
      request: {
        path: `/api/cases/${CASE}/report/sign`,
        method: "POST",
        body: {},
      },
    });
    store.dispatch(reportActions.RETRY_SAVE());
    await advance(changeDebounceMs + 1);
    expect((await listRows()).map((row) => row.kind)).toEqual([
      REPORT_WRITE_KINDS.version,
      REPORT_WRITE_KINDS.sign,
    ]);
  });
});
