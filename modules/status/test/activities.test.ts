/**
 * The status bar's activity registry: what runs now, as the bar shows it. Breaks if an activity
 * stays in the bar after it ended (a stuck spinner), if two runs of one activity end it at the first
 * finish, if a module's action stops starting or ending its activity, or if a saga's own activity
 * outlives the saga when it fails.
 */
import { runSaga } from "redux-saga";
import { assistActions } from "@/modules/assist/reducer";
import { keyImageActions } from "@/modules/keyimage/reducer";
import type { OutboxItem } from "@/modules/outbox/journal";
import { outboxActions } from "@/modules/outbox/reducer";
import { reportActions } from "@/modules/report/reducer";
import { activityOpsOf } from "@/modules/status/activities";
import {
  STATUS_INITIAL_STATE,
  statusActions,
  statusSlice,
  type StatusState,
} from "@/modules/status/reducer";
import { trackActivity } from "@/modules/status/sagas";
import { pickFreshestActivity } from "@/modules/status/selectors";
import { activityText, resolveStatusStrings } from "@/modules/status/strings";
import { DEFAULT_LOCALE } from "@/modules/i18n";

const reduce = (...actions: Parameters<typeof statusSlice.reducer>[1][]) =>
  actions.reduce<StatusState>(
    (state, action) => statusSlice.reducer(state, action),
    STATUS_INITIAL_STATE,
  );

const item = (kind: string): OutboxItem =>
  ({ kind, seq: 1, path: "/api" }) as unknown as OutboxItem;

describe("activity registry", () => {
  it("keeps an activity until its last run finishes", () => {
    const start = statusActions.START_ACTIVITY({
      id: "review",
      key: "reviewing",
    });
    const finish = statusActions.FINISH_ACTIVITY({ id: "review" });
    expect(reduce(start, start, finish).data.activities).toHaveLength(1);
    expect(reduce(start, start, finish, finish).data.activities).toEqual([]);
  });

  it("ends every run at once on a clearing finish, and ignores ids not running", () => {
    const start = statusActions.START_ACTIVITY({
      id: "review",
      key: "reviewing",
    });
    const state = reduce(
      start,
      start,
      statusActions.FINISH_ACTIVITY({ id: "review", all: true }),
      statusActions.FINISH_ACTIVITY({ id: "nothing" }),
    );
    expect(state.data.activities).toEqual([]);
  });

  it("orders activities by start and clamps progress", () => {
    const state = reduce(
      statusActions.START_ACTIVITY({ id: "a", key: "reviewing" }),
      statusActions.START_ACTIVITY({ id: "b", key: "uploadingKeyImage" }),
      statusActions.PROGRESS_ACTIVITY({ id: "b", progress: 1.7 }),
    );
    expect(state.data.activities.map((activity) => activity.id)).toEqual([
      "a",
      "b",
    ]);
    expect(state.data.activities[1].progress).toBe(1);
  });

  it("hands over to a message as the activity ends", () => {
    const state = reduce(
      statusActions.START_ACTIVITY({ id: "save", key: "sendingChanges" }),
      statusActions.FINISH_ACTIVITY({
        id: "save",
        handover: { source: "report", key: "settingSaved", tone: "ok" },
      }),
    );
    expect(state.data.activities).toEqual([]);
    expect(state.data.messages.at(-1)?.key).toBe("settingSaved");
  });

  it("labels an activity in the reader's locale, with its progress", () => {
    const [activity] = reduce(
      statusActions.START_ACTIVITY({
        id: "upload",
        key: "uploadingKeyImage",
        progress: 0.42,
      }),
    ).data.activities;
    expect(
      activityText(activity, resolveStatusStrings(DEFAULT_LOCALE)),
    ).toEqual({ label: "Uploading the key image…", progress: "42%" });
  });
});

describe("activity bindings", () => {
  it("starts and ends the review with its request, and clears it when the case closes", () => {
    expect(activityOpsOf(assistActions.POST_REVIEW(), [])).toEqual([
      { op: "start", id: "review", key: "reviewing" },
    ]);
    expect(
      activityOpsOf(
        assistActions.POST_REVIEW_FAILED({
          error: "NETWORK",
          unavailable: false,
        }),
        [],
      ),
    ).toMatchObject([{ op: "finish", id: "review", all: true }]);
    expect(activityOpsOf(reportActions.CLOSED(), [])).toContainEqual({
      op: "finish",
      id: "review",
      all: true,
    });
  });

  it("follows Generate conclusion and each key image capture by its request", () => {
    expect(activityOpsOf(assistActions.POST_CONCLUSION(), [])).toEqual([
      { op: "start", id: "conclusion", key: "generatingConclusion" },
    ]);
    const requested = keyImageActions.CAPTURE_REQUESTED({
      requestId: "r1",
    } as Parameters<typeof keyImageActions.CAPTURE_REQUESTED>[0]);
    expect(activityOpsOf(requested, [])).toEqual([
      { op: "start", id: "capture.r1", key: "capturingKeyImage" },
    ]);
    const failed = keyImageActions.CAPTURE_FAILED({
      requestId: "r1",
    } as Parameters<typeof keyImageActions.CAPTURE_FAILED>[0]);
    expect(activityOpsOf(failed, [])).toMatchObject([
      {
        op: "finish",
        id: "capture.r1",
        all: true,
        handover: { key: "keyImageFailed" },
      },
    ]);
  });

  it("shows journal writes by kind, the report's save among them, and ends all on a drain", () => {
    expect(
      activityOpsOf(
        outboxActions.SENDING({ item: item("report.keyImage") }),
        [],
      ),
    ).toEqual([
      { op: "start", id: "outbox.report.keyImage", key: "uploadingKeyImage" },
    ]);
    expect(
      activityOpsOf(
        outboxActions.SENDING({ item: item("report.version") }),
        [],
      ),
    ).toEqual([
      { op: "start", id: "outbox.report.version", key: "savingReport" },
    ]);
    const running = reduce(
      statusActions.START_ACTIVITY({ id: "outbox.x", key: "sendingChanges" }),
      statusActions.START_ACTIVITY({ id: "review", key: "reviewing" }),
    ).data.activities;
    expect(
      activityOpsOf(outboxActions.DRAINED({ offline: false }), running),
    ).toEqual([{ op: "finish", id: "outbox.x", all: true }]);
  });
});

describe("trackActivity", () => {
  it("shows a saga's run and ends it when the saga throws", async () => {
    function* failing(): Generator<unknown, number, unknown> {
      throw new Error("boom");
    }
    function* root() {
      try {
        yield* trackActivity({ id: "pdf", key: "renderingPdf" }, failing, []);
      } catch {
        // The failure is the worker's to report.
      }
    }
    let state = STATUS_INITIAL_STATE;
    const seen: number[] = [];
    await runSaga(
      {
        dispatch: (action: Parameters<typeof statusSlice.reducer>[1]) => {
          state = statusSlice.reducer(state, action);
          seen.push(state.data.activities.length);
        },
        getState: () => ({ status: state }),
      },
      root,
    ).toPromise();
    expect(seen).toEqual([1, 0]);
  });
});

describe("the one status line", () => {
  it("shows the activity started or updated last, nothing once all ended", () => {
    const state = reduce(
      statusActions.START_ACTIVITY({ id: "stats", key: "loadingStats" }),
      statusActions.START_ACTIVITY({ id: "history", key: "loadingHistory" }),
    );
    const [stats, history] = state.data.activities;
    expect(
      pickFreshestActivity([stats, { ...history, at: stats.at - 1 }])?.id,
    ).toBe("stats");
    expect(
      pickFreshestActivity([
        { ...stats, at: 1 },
        { ...history, at: 2 },
      ])?.id,
    ).toBe("history");
    expect(pickFreshestActivity([])).toBeNull();
  });

  it("leaves the review's outcome in the line as it ends", () => {
    const [op] = activityOpsOf(
      assistActions.POST_REVIEW_SUCCEEDED({ caseId: "c", suggestions: [] }),
      [],
    );
    expect(op).toMatchObject({
      op: "finish",
      handover: { key: "reviewDone", params: { count: 0 } },
    });
  });
});
