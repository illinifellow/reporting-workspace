/**
 * Sign through the outbound journal: a sign the server takes puts the case on hold and keeps it on
 * screen for a moment before Auto Next opens the next case (a Reopen in that pause keeps the reader
 * on it, and a press on Reopen right after the sign landed, meant for Sign, does nothing); the signed
 * version becomes the base of later writes; a sign the server refuses leaves the journal and the report is read again. Breaks if the
 * next case replaces the signed one before the reader can see the hold (Sign looks like it did
 * nothing), if a Reopen is followed by a jump to another case, or if a refused sign stays in the
 * journal and holds every later write of the report ("an earlier change wasn't accepted").
 */
import {
  configureStore,
  type Middleware,
  type UnknownAction,
} from "@reduxjs/toolkit";
import createSagaMiddleware, { type Task } from "redux-saga";
import { all, fork, takeLatest } from "redux-saga/effects";
import { assistSlice } from "@/modules/assist/reducer";
import { caseActions, caseSlice } from "@/modules/case/reducer";
import * as http from "@/modules/http";
import { ApiRequestError } from "@/modules/http";
import { keyImageSlice } from "@/modules/keyimage/reducer";
import { lateralitySlice } from "@/modules/laterality/reducer";
import { appendWrite, listRows } from "@/modules/outbox";
import { outboxSlice } from "@/modules/outbox/reducer";
import { drainLoopSaga } from "@/modules/outbox/sagas";
import { REPORT_CONFIG } from "@/modules/report/config";
import { reportActions, reportSlice } from "@/modules/report/reducer";
import { reportOutboxEffects } from "@/modules/report/sagas/outbox";
import { reopenSaga } from "@/modules/report/sagas/sign";
import { signWrite } from "@/modules/report/services";
import { settingsSlice } from "@/modules/settings/reducer";
import { statusSlice } from "@/modules/status/reducer";
import { getWorkspaceDatabase } from "@/modules/storage";
import { worklistActions, worklistSlice } from "@/modules/worklist/reducer";

jest.mock("@/modules/http", () => ({
  ...jest.requireActual("@/modules/http"),
  apiRequest: jest.fn(),
}));

const apiRequest = http.apiRequest as jest.MockedFunction<
  typeof http.apiRequest
>;
const CASE = "Sg4nQ2mZpLw";
const { autoNextDelayMs, reopenGuardMs } = REPORT_CONFIG.timings;

/** Answer of the sign route. */
let signAnswer: () => unknown = () => ({});

/** Every action the store saw, in order. */
let seen: UnknownAction[] = [];

/** The sagas of the current test (cancelled after it, so no loop outlives its test). */
let running: Task | null = null;

/** Keeps every action the store sees in {@link seen}. */
const recorder: Middleware = () => (next) => (action) => {
  seen.push(action as UnknownAction);
  return next(action);
};

/** A store with the report's slices, the journal and its report side, the case open as a draft. */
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
      settings: settingsSlice.reducer,
      status: statusSlice.reducer,
    },
    middleware: (defaults) =>
      defaults({ serializableCheck: false, immutableCheck: false })
        .prepend(recorder)
        .concat(saga),
  });
  running = saga.run(function* root() {
    yield all([
      fork(drainLoopSaga),
      ...reportOutboxEffects(),
      takeLatest(reportActions.POST_REOPEN_REQUESTED.type, reopenSaga),
    ]);
  });
  store.dispatch(caseActions.OPENED({ id: CASE }));
  store.dispatch(reportActions.GET_REPORT({ caseId: CASE }));
  store.dispatch(
    reportActions.GET_REPORT_SUCCEEDED({
      caseId: CASE,
      signQueued: false,
      caseStatus: "draft",
      seq: 2,
      kind: "edit",
      epoch: 1,
      document: { type: "doc", content: [] },
      keyImageUrls: {},
      unsavedDocument: null,
      holdUntil: null,
      signedAt: null,
      clinicalHistory: "",
    }),
  );
  return store;
};

/** Presses Sign the way `signSaga` does once the text is saved: pending, then the journal row. */
const sign = async (store: ReturnType<typeof startStore>) => {
  store.dispatch(reportActions.POST_SIGN());
  await appendWrite(
    signWrite(CASE, null, {
      seq: 2,
      epoch: 1,
      documentHash: "hash",
      signals: {
        lateralityFlags: 0,
        aiSuggestionsAccepted: 0,
        priorsViewed: 0,
      },
    }),
  );
  store.dispatch({ type: "outbox/KICK" });
};

/** Time IndexedDB and a pass of the journal take after a timer fires. */
const SETTLE_MS = 200;

/**
 * Lets `ms` of real time pass (IndexedDB does not complete under fake timers).
 *
 * @param ms - Milliseconds.
 */
const advance = (ms: number) =>
  new Promise<void>((resolve) => setTimeout(resolve, ms + SETTLE_MS));

const opensNext = () =>
  seen.some((action) => worklistActions.OPEN_FIRST_UNREAD.match(action));

beforeEach(async () => {
  await (await getWorkspaceDatabase()).outbox.clear();
  seen = [];
  apiRequest.mockReset();
  apiRequest.mockImplementation(async (path) => {
    if (!path.endsWith("/report/sign")) return {} as never;
    return signAnswer() as never;
  });
});

afterEach(() => running?.cancel());

describe("sign", () => {
  const onHold = () => ({
    status: "on_hold",
    holdUntil: "2026-12-17T21:00:00Z",
    signedAt: "2026-12-17T20:50:00Z",
  });

  it("shows the hold before Auto Next opens the next case", async () => {
    signAnswer = onHold;
    const store = startStore();
    await sign(store);
    await advance(0);
    expect(store.getState().report.data.caseStatus).toBe("on_hold");
    expect(opensNext()).toBe(false);
    await advance(autoNextDelayMs);
    expect(opensNext()).toBe(true);
  });

  it("names the signed version as the base of the next write", async () => {
    signAnswer = () => ({ ...onHold(), seq: 3 });
    const store = startStore();
    await sign(store);
    await advance(0);
    expect(store.getState().report.data.baseSeq).toBe(3);
  });

  it("ignores a Reopen pressed right after the sign landed (a repeated Sign press)", async () => {
    signAnswer = onHold;
    const store = startStore();
    await sign(store);
    await advance(0);
    store.dispatch(reportActions.POST_REOPEN_REQUESTED());
    await advance(0);
    expect(
      apiRequest.mock.calls.some(([path]) => path.endsWith("/report/reopen")),
    ).toBe(false);
    expect(store.getState().report.data.caseStatus).toBe("on_hold");
  });

  it("stays on the signed case when the reader reopens it during the pause", async () => {
    signAnswer = onHold;
    const store = startStore();
    await sign(store);
    await advance(reopenGuardMs);
    store.dispatch(reportActions.POST_REOPEN_REQUESTED());
    await advance(autoNextDelayMs);
    expect(opensNext()).toBe(false);
  });

  it("drops a refused sign from the journal and reads the report again", async () => {
    signAnswer = () => {
      throw new ApiRequestError(409, "INVALID_CASE_STATUS", null, null, {
        error: { code: "INVALID_CASE_STATUS" },
      });
    };
    const store = startStore();
    await sign(store);
    await advance(0);
    expect(await listRows()).toEqual([]);
    expect(seen.some((action) => reportActions.RELOAD.match(action))).toBe(
      true,
    );
    expect(store.getState().report.requests.sign).toBe("failure");
  });
});
