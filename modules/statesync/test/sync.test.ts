/**
 * @file State sync: an empty browser takes the account's state from the server and never overwrites
 * it, a key only this computer holds goes up, a change made offline goes out from its revision, a
 * change made on two computers keeps the newer and sets the other aside with a notice, and the local
 * drafts of signed cases are forgotten.
 */
import { runSaga, type Saga } from "redux-saga";
import * as http from "@/modules/http";
import { listRows } from "@/modules/outbox";
import { outboxActions } from "@/modules/outbox";
import {
  baseKeyOf,
  changedAtKeyOf,
  historyKeyOf,
  revisionKeyOf,
  STATE_WRITE_KIND,
  writeSyncedSaga,
} from "@/modules/statesync";
import {
  hydrateSaga,
  pullSaga,
  reconcileSaga,
  stateSentSaga,
} from "@/modules/statesync/sagas";
import {
  getWorkspaceDatabase,
  readSetting,
  writeSetting,
} from "@/modules/storage";
import { caseActions } from "@/modules/case/reducer";
import { worklistActions } from "@/modules/worklist/reducer";
import { createStore } from "@/store/configureStore";

jest.mock("@/modules/http", () => ({
  ...jest.requireActual("@/modules/http"),
  apiRequest: jest.fn(),
}));

const apiRequest = http.apiRequest as jest.MockedFunction<
  typeof http.apiRequest
>;

/** Runs a saga to its end, collecting what it dispatched. */
const run = async <Args extends unknown[]>(saga: Saga<Args>, ...args: Args) => {
  const dispatched: { type: string; payload?: unknown }[] = [];
  await runSaga(
    {
      dispatch: (action: { type: string }) => dispatched.push(action),
      getState: () => ({ case: { data: { openId: "open" } } }),
    },
    saga,
    ...args,
  ).toPromise();
  return dispatched;
};

const PREFS = "settings.preferences";

beforeEach(async () => {
  apiRequest.mockReset();
  const database = await getWorkspaceDatabase();
  await Promise.all([
    database.settings.clear(),
    database.outbox.clear(),
    database.reportDrafts.clear(),
  ]);
});

/** The waiting state changes, by key. */
const waitingChanges = async () =>
  (await listRows())
    .filter((row) => row.kind === STATE_WRITE_KIND)
    .map(
      (row) =>
        (
          row.request.body as {
            changes: { key: string; baseRevision: number }[];
          }
        ).changes[0],
    );

describe("hydrate", () => {
  /** A new browser must open with the account's settings, not push its defaults over them. */
  it("gives an empty browser the server's state", async () => {
    apiRequest.mockResolvedValueOnce({
      entries: [
        {
          key: PREFS,
          value: { display: { textSize: "large" } },
          revision: 3,
          updatedAt: "2026-12-16T10:00:00.000Z",
        },
      ],
    });
    await run(hydrateSaga);
    expect(await readSetting(PREFS)).toEqual({
      display: { textSize: "large" },
    });
    expect(await readSetting(revisionKeyOf(PREFS))).toBe(3);
    expect(await waitingChanges()).toEqual([]);
  });

  /** A key only this computer has is the account's too, from now on. */
  it("sends up a key the server does not hold", async () => {
    await writeSetting("worklist.view", { tab: "drafts" });
    apiRequest.mockResolvedValueOnce({ entries: [] });
    await run(hydrateSaga);
    expect(await waitingChanges()).toEqual([
      expect.objectContaining({ key: "worklist.view", baseRevision: 0 }),
    ]);
  });

  /** An edit made offline must reach the server, not be overwritten by it at the next start. */
  it("keeps an offline change and sends it from its revision", async () => {
    await writeSetting(revisionKeyOf(PREFS), 3);
    await run(writeSyncedSaga, PREFS, { display: { textSize: "small" } });
    apiRequest.mockResolvedValueOnce({
      entries: [
        {
          key: PREFS,
          value: { display: { textSize: "large" } },
          revision: 3,
          updatedAt: "2026-12-16T10:00:00.000Z",
        },
      ],
    });
    await run(hydrateSaga);
    expect(await readSetting(PREFS)).toEqual({
      display: { textSize: "small" },
    });
    expect(await waitingChanges()).toEqual([
      expect.objectContaining({ key: PREFS, baseRevision: 3 }),
    ]);
  });

  /** Without a connection the workspace must still open, on its local values. */
  it("falls back to the local values offline", async () => {
    apiRequest.mockRejectedValueOnce(
      new http.ApiRequestError(0, null, null, null, null),
    );
    const dispatched = await run(hydrateSaga);
    expect(dispatched.at(-1)).toMatchObject({ payload: { offline: true } });
  });
});

describe("two computers", () => {
  const staleAnswer = (updatedAt: string) =>
    outboxActions.SENT({
      item: { kind: STATE_WRITE_KIND } as never,
      body: { changes: [] },
      result: {
        results: [
          {
            id: "x",
            key: PREFS,
            status: "stale",
            revision: 5,
            value: { from: "other" },
            updatedAt,
          },
        ],
      },
    });

  /** The other computer changed it later: its value stands, ours is kept aside, the reader is told. */
  it("takes the newer server value and keeps ours in history", async () => {
    await writeSetting(PREFS, { from: "here" });
    await writeSetting(
      "changedAt:settings.preferences",
      Date.parse("2026-12-16T09:00:00Z"),
    );
    const dispatched = await run(
      stateSentSaga,
      staleAnswer("2026-12-16T10:00:00Z"),
    );
    expect(await readSetting(PREFS)).toEqual({ from: "other" });
    expect(await readSetting(revisionKeyOf(PREFS))).toBe(5);
    expect(await readSetting(historyKeyOf(PREFS))).toEqual([
      expect.objectContaining({ value: { from: "here" } }),
    ]);
    expect(dispatched.map((action) => action.type)).toContain("notices/SHOW");
  });

  /** Ours is later: it goes out again from the server's revision, theirs is kept aside. */
  it("sends our newer value again from the server's revision", async () => {
    await writeSetting(PREFS, { from: "here" });
    await writeSetting(
      "changedAt:settings.preferences",
      Date.parse("2026-12-16T11:00:00Z"),
    );
    await run(stateSentSaga, staleAnswer("2026-12-16T10:00:00Z"));
    expect(await readSetting(PREFS)).toEqual({ from: "here" });
    expect(await waitingChanges()).toEqual([
      expect.objectContaining({ key: PREFS, baseRevision: 5 }),
    ]);
    expect(await readSetting(historyKeyOf(PREFS))).toEqual([
      expect.objectContaining({ value: { from: "other" } }),
    ]);
  });
});

describe("per-field merge", () => {
  const stale = (value: unknown, updatedAt: string) =>
    outboxActions.SENT({
      item: { kind: STATE_WRITE_KIND } as never,
      body: { changes: [] },
      result: {
        results: [
          {
            id: "x",
            key: PREFS,
            status: "stale",
            revision: 7,
            value,
            updatedAt,
          },
        ],
      },
    });

  /** Two computers changing different options must both keep their change, with no history entry. */
  it("combines changes to different options and sends the result", async () => {
    await writeSetting(baseKeyOf(PREFS), {
      display: { textSize: "medium", theme: "dark" },
    });
    await writeSetting(PREFS, {
      display: { textSize: "large", theme: "dark" },
    });
    await writeSetting(
      changedAtKeyOf(PREFS),
      Date.parse("2026-12-16T09:00:00Z"),
    );
    const dispatched = await run(
      stateSentSaga,
      stale(
        {
          display: { textSize: "medium", theme: "light" },
          panes: { report: { theme: "light" } },
        },
        "2026-12-16T10:00:00Z",
      ),
    );
    const merged = {
      display: { textSize: "large", theme: "light" },
      panes: { report: { theme: "light" } },
    };
    expect(await readSetting(PREFS)).toEqual(merged);
    expect(await readSetting(historyKeyOf(PREFS))).toBeUndefined();
    expect(await waitingChanges()).toEqual([
      expect.objectContaining({ key: PREFS, baseRevision: 7 }),
    ]);
    expect(dispatched.map((action) => action.type)).toEqual(
      expect.arrayContaining([
        "settings/READ_PREFERENCES",
        "statesync/KEY_CHANGED",
        "notices/SHOW",
      ]),
    );
  });

  /** An applied change becomes the base of the next merge. */
  it("keeps the applied value as the merge base", async () => {
    await run(
      stateSentSaga,
      outboxActions.SENT({
        item: { kind: STATE_WRITE_KIND } as never,
        body: { changes: [{ id: "a", key: PREFS, value: { v: 1 } }] },
        result: {
          results: [{ id: "a", key: PREFS, status: "applied", revision: 2 }],
        },
      }),
    );
    expect(await readSetting(baseKeyOf(PREFS))).toEqual({ v: 1 });
    expect(await readSetting(revisionKeyOf(PREFS))).toBe(2);
  });
});

describe("while running", () => {
  /** A change made on another computer must show here without a reload. */
  it("takes and announces a key another computer changed", async () => {
    await writeSetting(PREFS, { display: { textSize: "medium" } });
    await writeSetting(revisionKeyOf(PREFS), 2);
    apiRequest.mockResolvedValueOnce({
      entries: [
        {
          key: PREFS,
          value: { display: { textSize: "large" } },
          revision: 3,
          updatedAt: "2026-12-16T10:00:00.000Z",
        },
      ],
    });
    const dispatched = await run(reconcileSaga, true);
    expect(await readSetting(PREFS)).toEqual({
      display: { textSize: "large" },
    });
    expect(dispatched.map((action) => action.type)).toEqual([
      "settings/READ_PREFERENCES",
      "statesync/KEY_CHANGED",
    ]);
  });

  /** A settings reset on the server must not be undone by the values this browser still holds. */
  it("forgets a key the server no longer holds instead of sending it back", async () => {
    await writeSetting(PREFS, { display: { textSize: "large" } });
    await writeSetting(revisionKeyOf(PREFS), 4);
    await writeSetting(baseKeyOf(PREFS), { display: { textSize: "large" } });
    apiRequest.mockResolvedValueOnce({ entries: [] });
    await run(hydrateSaga);
    expect(await readSetting(PREFS)).toBeUndefined();
    expect(await readSetting(revisionKeyOf(PREFS))).toBeUndefined();
    expect(await waitingChanges()).toEqual([]);
  });
  /**
   * A read the server failed (a 500 from a dropped database connection) must be reported as worth
   * repeating, or a change made on another computer stays unseen until the next focus.
   */
  it("reports a server failure so the read is tried again, and a lost connection as settled", async () => {
    const hydrated = async () => {
      let result: unknown;
      await runSaga(
        {
          dispatch: () => undefined,
          getState: () => ({ statesync: { data: { hydrated: true } } }),
        },
        function* () {
          result = yield* pullSaga();
        },
      ).toPromise();
      return result;
    };
    apiRequest.mockRejectedValueOnce(
      new http.ApiRequestError(500, "INTERNAL_ERROR", null, null, null),
    );
    expect(await hydrated()).toBe(false);
    apiRequest.mockRejectedValueOnce(
      new http.ApiRequestError(0, null, null, null, null),
    );
    expect(await hydrated()).toBe(true);
    apiRequest.mockResolvedValueOnce({ entries: [] });
    expect(await hydrated()).toBe(true);
  });
});

describe("signed cases", () => {
  /** A signed report's draft is stale text; the open case keeps its own until it closes. */
  it("forgets the drafts of signed cases except the open one", async () => {
    const database = await getWorkspaceDatabase();
    const draft = (caseId: string) => ({
      caseId,
      baseSeq: 1,
      epoch: 1,
      document: {},
      updatedAt: 1,
    });
    await database.reportDrafts.bulkPut([
      draft("signed"),
      draft("draft"),
      draft("open"),
    ]);
    const store = createStore();
    store.dispatch(caseActions.OPENED({ id: "open" }));
    store.dispatch(
      worklistActions.CASE_STATE_CHANGED({ id: "signed", status: "signed" }),
    );
    store.dispatch(
      worklistActions.CASE_STATE_CHANGED({ id: "open", status: "signed" }),
    );
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(
      (await database.reportDrafts.toArray()).map((row) => row.caseId).sort(),
    ).toEqual(["draft", "open"]);
  });
});
